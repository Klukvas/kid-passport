import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { localToInstant } from '@kp/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { JobHandler, type JobContext } from '../../src/core/jobs/job-handler.js';
import { CONCURRENCY, JobRunner, LEASE_MS, MAX_ATTEMPTS } from '../../src/core/jobs/job-runner.js';
import { JobsService } from '../../src/core/jobs/jobs.service.js';
import { startApp, type TestApp } from '../helpers/app.js';

@Injectable()
class Handlers {
  /** Stands for the effect of a job; a set, as an idempotent handler would keep it. */
  readonly effects = new Set<string>();
  calls = 0;
  hourlyCalls = 0;
  failWith?: Error;
  during?: (context: JobContext) => Promise<void>;

  @JobHandler('test.work')
  async work(payload: unknown, context: JobContext): Promise<void> {
    this.calls += 1;
    await this.during?.(context);
    if (this.failWith) throw this.failWith;
    this.effects.add((payload as { key: string }).key);
  }

  hungSignal?: AbortSignal;

  /** Never settles and ignores the signal. */
  @JobHandler('test.hung', { maxMs: 300 })
  hung(_: unknown, context: JobContext): Promise<void> {
    this.hungSignal = context.signal;
    return new Promise(() => undefined);
  }

  @JobHandler('test.hourly', { every: 'hour' })
  async hourly(): Promise<void> {
    this.hourlyCalls += 1;
  }
}

let t: TestApp;
let runner: JobRunner;
let jobs: JobsService;
let handlers: Handlers;

beforeAll(async () => {
  t = await startApp({ providers: [Handlers] });
  runner = t.app.get(JobRunner);
  jobs = t.app.get(JobsService);
  handlers = t.app.get(Handlers);
});
beforeEach(async () => {
  await t.prisma.job.deleteMany();
  handlers.effects.clear();
  handlers.calls = 0;
  handlers.hourlyCalls = 0;
  handlers.failWith = undefined;
  handlers.during = undefined;
  handlers.hungSignal = undefined;
});
afterAll(() => t.close());

const after = (ms: number, from = new Date()) => new Date(from.getTime() + ms);
async function add(runAt = new Date()) {
  const dedupeKey = randomUUID();
  await jobs.enqueue({ kind: 'test.work', dedupeKey, payload: { key: dedupeKey }, runAt });
  return (await t.prisma.job.findUniqueOrThrow({ where: { dedupeKey } })).id;
}
const row = (id: string) => t.prisma.job.findUniqueOrThrow({ where: { id } });

describe('jobs', () => {
  it('creates a job once per key and leaves unknown kinds and future jobs alone', async () => {
    await jobs.enqueue({ kind: 'test.work', dedupeKey: 'same' });
    await jobs.enqueue({ kind: 'test.work', dedupeKey: 'same' });
    await jobs.enqueue({ kind: 'later.package', dedupeKey: 'other' });
    await add(after(60_000));
    expect(await t.prisma.job.count()).toBe(3);
    expect(await runner.claim()).toHaveLength(1);
  });

  it('gives each job to exactly one of two concurrent claimers', async () => {
    for (let i = 0; i < 30; i++) await add();
    const claimed = (await Promise.all([1, 2, 3, 4].map(() => runner.claim()))).flat();
    expect(claimed).toHaveLength(30);
    expect(new Set(claimed.map((j) => j.id)).size).toBe(30);
    expect(new Set(claimed.map((j) => j.lockToken)).size).toBe(30);
  });

  it('runs again after a crash before the work, once the lease expires', async () => {
    const id = await add();
    const start = new Date();
    expect(await runner.claim(start)).toHaveLength(1);
    await runner.tick(after(LEASE_MS - 1000, start));
    expect(handlers.calls).toBe(0);
    await runner.tick(after(LEASE_MS + 1000, start));
    expect(handlers.effects.size).toBe(1);
    expect((await row(id)).status).toBe('DONE');
  });

  it('runs again after a crash after the work, with one effect', async () => {
    const id = await add();
    const start = new Date();
    const [job] = await runner.claim(start);
    await handlers.work(job!.payload, { id, attempt: 1, signal: new AbortController().signal });
    await runner.tick(after(LEASE_MS + 1000, start));
    expect([handlers.calls, handlers.effects.size]).toEqual([2, 1]);
    expect((await row(id)).status).toBe('DONE');
  });

  it('does not let a runner that lost the lease finish or fail the job', async () => {
    const id = await add();
    const start = new Date();
    const [stale] = await runner.claim(start);
    const [fresh] = await runner.claim(after(LEASE_MS + 1000, start));
    expect(fresh!.attempts).toBe(2);
    expect(await runner.renew(stale!)).toBe(false);
    expect(await runner.complete(stale!)).toBe(false);
    await runner.fail(stale!, new Error('late'));
    expect((await row(id)).lockToken).toBe(fresh!.lockToken);
    expect(await runner.complete(fresh!)).toBe(true);
  });

  it('renews the lease while working and aborts when it is lost', async () => {
    const id = await add(after(-LEASE_MS));
    // Claimed in the past, so that the lease is about to expire.
    const [job] = await runner.claim(after(-LEASE_MS + 5_000));
    const before = (await row(id)).lockedUntil!.getTime();
    const sleep = () => new Promise((resolve) => setTimeout(resolve, 120));
    let renewed = 0;
    let aborted = false;
    handlers.during = async ({ signal }) => {
      await sleep();
      renewed = (await row(id)).lockedUntil!.getTime();
      await t.prisma.job.update({ where: { id }, data: { lockToken: randomUUID() } });
      await sleep();
      aborted = signal.aborted;
    };
    await runner.run(job!, 30);
    expect(renewed).toBeGreaterThan(before + 60_000);
    expect(aborted).toBe(true);
    expect((await row(id)).status).toBe('READY');
  });

  it('backs off and gives up after the last attempt, keeping no error message', async () => {
    const id = await add();
    handlers.failWith = new TypeError('could not notify person@test.example');
    let now = new Date();
    let previousDelay = 0;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      await runner.tick(now);
      expect(handlers.calls).toBe(attempt);
      const job = await row(id);
      expect(job.attempts).toBe(attempt);
      const delay = job.runAt.getTime() - Date.now();
      expect(delay).toBeGreaterThanOrEqual(previousDelay - 1000);
      previousDelay = delay;
      now = after(1000, job.runAt);
    }
    expect(await row(id)).toMatchObject({ status: 'DEAD', lastError: 'TypeError' });
    await runner.tick(after(86_400_000, now));
    expect(handlers.calls).toBe(MAX_ATTEMPTS);
  });

  it('buries a job whose runner died on the last attempt', async () => {
    const id = await add();
    await t.prisma.job.update({
      where: { id },
      data: { attempts: MAX_ATTEMPTS, lockedUntil: new Date(Date.now() - 1000) },
    });
    await runner.tick();
    expect(handlers.calls).toBe(0);
    expect((await row(id)).status).toBe('DEAD');
  });

  it('creates a periodic job once per period, including the one missed while down', async () => {
    const at = (time: string) => new Date(`2026-12-23T${time}Z`);
    await Promise.all([runner.tick(at('10:05:00')), runner.tick(at('10:05:00'))]);
    await runner.tick(at('10:55:00'));
    // Down until the afternoon: the current period runs at start, past ones are not replayed.
    await runner.tick(at('14:20:00'));
    // The application has periodic jobs of its own.
    const jobsOfTest = await t.prisma.job.findMany({
      where: { kind: 'test.hourly' },
      orderBy: { dedupeKey: 'asc' },
    });
    const keys = jobsOfTest.map((j) => j.dedupeKey);
    expect(keys).toEqual([
      'test.hourly:2026-12-23T10:00:00.000Z',
      'test.hourly:2026-12-23T14:00:00.000Z',
    ]);
    expect(handlers.hourlyCalls).toBe(2);
  });

  it('runs a one-off job that became due while the server was down', async () => {
    const id = await add(after(-7 * 86_400_000));
    await runner.tick();
    expect((await row(id)).status).toBe('DONE');
  });

  const addHung = async () => {
    const dedupeKey = randomUUID();
    await jobs.enqueue({ kind: 'test.hung', dedupeKey });
    return (await t.prisma.job.findUniqueOrThrow({ where: { dedupeKey } })).id;
  };

  it('keeps polling while a job hangs, and fails that job after its time limit', async () => {
    const hung = await addHung();
    runner.start(20);
    await vi.waitFor(() => expect(handlers.hungSignal).toBeDefined());
    const work = await add();
    await vi.waitFor(async () => expect((await row(work)).status).toBe('DONE'));
    expect(handlers.hungSignal!.aborted).toBe(false);
    await vi.waitFor(async () =>
      expect(await row(hung)).toMatchObject({
        status: 'READY',
        lockedUntil: null,
        lastError: 'JobTimeoutError',
      }),
    );
    expect(handlers.hungSignal!.aborted).toBe(true);
    await runner.beforeApplicationShutdown();
  });

  it('claims again at once while there is a backlog', async () => {
    const count = CONCURRENCY * 3 + 1;
    for (let i = 0; i < count; i++) await add();
    // The timer never fires during the test.
    runner.start(3_600_000);
    await vi.waitFor(() => expect(handlers.effects.size).toBe(count), { timeout: 5000 });
    await runner.beforeApplicationShutdown();
  });

  it('stops waiting for a hung job on shutdown and leaves it to its lease', async () => {
    const id = await addHung();
    runner.start(3_600_000);
    await vi.waitFor(() => expect(handlers.hungSignal).toBeDefined());
    runner.shutdownMs = 50;
    await runner.beforeApplicationShutdown();
    expect(handlers.hungSignal!.aborted).toBe(true);
    const job = await row(id);
    expect(job.status).toBe('READY');
    expect(job.lockedUntil!.getTime()).toBeGreaterThan(Date.now());
  });

  it('starts nothing from a claim that returns after shutdown gave up waiting', async () => {
    const id = await add();
    const claim = runner.claim.bind(runner);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let returned = false;
    const spy = vi.spyOn(runner, 'claim').mockImplementationOnce(async (...args) => {
      const claimed = await claim(...args);
      await gate;
      returned = true;
      return claimed;
    });
    runner.start(3_600_000);
    await vi.waitFor(async () => expect((await row(id)).lockToken).not.toBeNull());
    runner.shutdownMs = 50;
    await runner.beforeApplicationShutdown();
    release();
    await vi.waitFor(() => expect(returned).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 100));
    spy.mockRestore();
    expect(handlers.calls).toBe(0);
    expect((await row(id)).status).toBe('READY');
  });

  it('retries on time although a lease renewal arrives after the failure', async () => {
    const id = await add();
    const [job] = await runner.claim();
    await runner.fail(job!, new Error('boom'));
    expect(await runner.renew(job!)).toBe(false);
    expect(await row(id)).toMatchObject({ status: 'READY', lockToken: null, lockedUntil: null });
  });

  it('keeps instants across DST changes, whatever the session time zone', async () => {
    for (const [date, time, zone, expected] of [
      // Skipped by the spring change: moves forward.
      ['2027-03-28', '03:30', 'Europe/Kyiv', '2027-03-28T01:30:00.000Z'],
      // Repeated in autumn: the first occurrence.
      ['2027-10-31', '03:30', 'Europe/Kyiv', '2027-10-31T00:30:00.000Z'],
      ['2027-03-28', '02:30', 'Europe/Warsaw', '2027-03-28T01:30:00.000Z'],
    ] as const) {
      await t.prisma.job.deleteMany();
      const runAt = localToInstant(date, time, zone);
      expect(runAt.toISOString()).toBe(expected);
      const id = await add(runAt);
      expect((await row(id)).runAt.toISOString()).toBe(expected);
      expect(await runner.claim(after(-1000, runAt))).toHaveLength(0);
      expect((await runner.claim(runAt)).map((j) => j.id)).toEqual([id]);
    }
  });
});
