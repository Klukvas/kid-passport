import {
  Inject,
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { ENV, type Env } from '../config/env.js';
import { describeError } from '../logging/redact.js';
import { captureError, captureSignal } from '../monitoring/monitoring.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  JOB_HANDLER,
  type JobContext,
  type JobHandlerOptions,
  type Period,
} from './job-handler.js';
import { JobsService } from './jobs.service.js';

export const TICK_MS = 10_000;
export const LEASE_MS = 2 * 60_000;
export const RENEW_MS = 30_000;
export const MAX_ATTEMPTS = 8;
export const MAX_RUN_MS = 10 * 60_000;
export const CONCURRENCY = 10;
export const SHUTDOWN_MS = 10_000;

const PERIOD_MS: Record<Period, number> = {
  quarterHour: 15 * 60_000,
  hour: 3_600_000,
  day: 86_400_000,
};

export interface ClaimedJob {
  id: string;
  kind: string;
  payload: unknown;
  attempts: number;
  lockToken: string;
}

type Handle = (payload: unknown, context: JobContext) => Promise<void>;

class JobTimeoutError extends Error {
  override readonly name = 'JobTimeoutError';
}

/** 30 s, 2 min, 8 min, ... capped at 6 hours. */
export const retryDelayMs = (attempts: number) =>
  Math.min(30_000 * 4 ** (attempts - 1), 6 * 3_600_000);

@Injectable()
export class JobRunner implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger('Jobs');
  private readonly handlers = new Map<
    string,
    Omit<JobHandlerOptions, 'kind'> & { handle: Handle }
  >();
  private timer?: NodeJS.Timeout;
  private polling?: Promise<void>;
  /** Runs in progress and how to give each of them up. */
  private readonly active = new Map<Promise<void>, () => void>();
  /** The last claim left work behind, so a free slot is filled without waiting for the timer. */
  private backlog = false;
  /** Counts shutdowns, so that a poll can tell that one began while it was claiming. */
  private stops = 0;
  shutdownMs = SHUTDOWN_MS;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly discovery: DiscoveryService,
    private readonly reflector: Reflector,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onApplicationBootstrap(): void {
    const scanner = new MetadataScanner();
    for (const { instance } of this.discovery.getProviders()) {
      if (!instance || typeof instance !== 'object') continue;
      const prototype = Object.getPrototypeOf(instance) as Record<string, Handle> | null;
      if (!prototype) continue;
      for (const name of scanner.getAllMethodNames(prototype)) {
        const method = prototype[name]!;
        const options = this.reflector.get<JobHandlerOptions | undefined>(JOB_HANDLER, method);
        if (options) this.register(options, method.bind(instance));
      }
    }
    if (this.env.workerEnabled) this.start();
  }

  start(everyMs = TICK_MS): void {
    this.timer = setInterval(() => this.loop(), everyMs);
    // The first poll runs at once: periods missed during downtime are caught up.
    this.loop();
  }

  /** Waits a limited time for running jobs; the rest are retried when their lease expires. */
  async beforeApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    this.timer = undefined;
    this.backlog = false;
    this.stops += 1;
    let deadline: NodeJS.Timeout | undefined;
    await Promise.race([
      Promise.resolve(this.polling).then(() => Promise.allSettled(this.active.keys())),
      new Promise((resolve) => (deadline = setTimeout(resolve, this.shutdownMs))),
    ]);
    clearTimeout(deadline);
    for (const abandon of this.active.values()) abandon();
  }

  register({ kind, ...options }: JobHandlerOptions, handle: Handle): void {
    if (this.handlers.has(kind)) throw new Error(`two handlers for job kind "${kind}"`);
    this.handlers.set(kind, { ...options, handle });
  }

  /** One poll that also waits for the jobs it started. */
  async tick(now = new Date()): Promise<number> {
    const started = await this.poll(now);
    await Promise.allSettled(started);
    return started.length;
  }

  async schedulePeriodic(now: Date): Promise<void> {
    for (const [kind, { every }] of this.handlers) {
      if (!every) continue;
      const size = PERIOD_MS[every];
      const start = new Date(Math.floor(now.getTime() / size) * size);
      await this.jobs.enqueue({ kind, dedupeKey: `${kind}:${start.toISOString()}`, runAt: now });
    }
  }

  /** Jobs whose runner died on the last allowed attempt. */
  async buryExhausted(now: Date): Promise<void> {
    const { count } = await this.prisma.job.updateMany({
      where: { status: 'READY', attempts: { gte: MAX_ATTEMPTS }, lockedUntil: { lt: now } },
      data: { status: 'DEAD', finishedAt: now, lockedUntil: null, lastError: 'lease expired' },
    });
    if (count > 0) captureSignal('job_dead');
  }

  /** Only kinds with a handler: the others wait for the code that knows them. */
  async claim(now = new Date(), limit = CONCURRENCY): Promise<ClaimedJob[]> {
    const kinds = [...this.handlers.keys()];
    if (kinds.length === 0) return [];
    return this.prisma.$queryRaw<ClaimedJob[]>`
      UPDATE jobs SET "lockedUntil" = ${new Date(now.getTime() + LEASE_MS)},
        "lockToken" = gen_random_uuid(), attempts = attempts + 1
      WHERE id IN (
        SELECT id FROM jobs
        WHERE status = 'READY' AND kind = ANY(${kinds}) AND "runAt" <= ${now}
          AND ("lockedUntil" IS NULL OR "lockedUntil" < ${now})
        ORDER BY "runAt" LIMIT ${limit} FOR UPDATE SKIP LOCKED
      )
      RETURNING id, kind, payload, attempts, "lockToken"`;
  }

  /** False when the lease now belongs to someone else. */
  async renew(job: ClaimedJob, now = new Date()): Promise<boolean> {
    const { count } = await this.prisma.job.updateMany({
      where: { id: job.id, lockToken: job.lockToken, status: 'READY' },
      data: { lockedUntil: new Date(now.getTime() + LEASE_MS) },
    });
    return count === 1;
  }

  /** False when another runner has taken the job over. */
  async complete(job: ClaimedJob): Promise<boolean> {
    const { count } = await this.prisma.job.updateMany({
      where: { id: job.id, lockToken: job.lockToken, status: 'READY' },
      data: { status: 'DONE', finishedAt: new Date(), lockedUntil: null, lastError: null },
    });
    return count === 1;
  }

  async fail(job: ClaimedJob, error: unknown, now = new Date()): Promise<void> {
    const dead = job.attempts >= MAX_ATTEMPTS;
    const code = (error as { code?: unknown } | null)?.code;
    const { count } = await this.prisma.job.updateMany({
      where: { id: job.id, lockToken: job.lockToken, status: 'READY' },
      data: {
        status: dead ? 'DEAD' : 'READY',
        finishedAt: dead ? now : null,
        runAt: new Date(now.getTime() + retryDelayMs(job.attempts)),
        lockedUntil: null,
        // A renewal still under way must not lease the job again and delay the retry.
        lockToken: null,
        // Never the message: it may quote the data.
        lastError: `${error instanceof Error ? error.name : typeof error}${typeof code === 'string' ? ` ${code}` : ''}`,
      },
    });
    if (count === 1 && dead) captureSignal('job_dead', { jobKind: job.kind });
  }

  async run(job: ClaimedJob, renewEveryMs = RENEW_MS): Promise<void> {
    const registered = this.handlers.get(job.kind);
    if (!registered) return;
    const abort = new AbortController();
    const heartbeat = setInterval(() => {
      this.renew(job).then(
        (held) => held || abort.abort(),
        (error: unknown) => this.logger.error(describeError(error)),
      );
    }, renewEveryMs);
    let timer: NodeJS.Timeout | undefined;
    let abandoned = false;
    const stopped = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        abort.abort();
        reject(new JobTimeoutError());
      }, registered.maxMs ?? MAX_RUN_MS);
    });
    const release = () => {
      clearInterval(heartbeat);
      clearTimeout(timer);
    };
    const context = { id: job.id, attempt: job.attempts, signal: abort.signal };
    const done = (async () => {
      try {
        // A handler that ignores the signal keeps running, but no longer holds a slot.
        await Promise.race([registered.handle(job.payload, context), stopped]);
        if (!abandoned) await this.complete(job);
      } catch (error) {
        if (abandoned) return;
        this.logger.error(`job ${job.kind} ${job.id}: ${describeError(error)}`);
        captureError(error, { jobKind: job.kind });
        await this.fail(job, error);
      } finally {
        release();
      }
    })();
    this.active.set(done, () => {
      abandoned = true;
      abort.abort();
      release();
    });
    try {
      await done;
    } finally {
      this.active.delete(done);
      if (this.backlog) this.loop();
    }
  }

  /** Claims what fits into the free slots and starts it, without waiting for the jobs. */
  private async poll(now: Date): Promise<Promise<void>[]> {
    const { stops } = this;
    this.backlog = false;
    await this.schedulePeriodic(now);
    await this.buryExhausted(now);
    const free = CONCURRENCY - this.active.size;
    const claimed = free > 0 ? await this.claim(now, free) : [];
    // Claimed too late: nothing would wait for these jobs, and their lease brings them back.
    if (stops !== this.stops) return [];
    this.backlog = claimed.length === free;
    return claimed.map((job) => {
      const run = this.run(job);
      // The lease brings the job back if even its failure could not be stored.
      run.catch((error: unknown) => this.logger.error(describeError(error)));
      return run;
    });
  }

  private loop(): void {
    if (this.polling || !this.timer) return;
    this.polling = this.poll(new Date())
      .then(
        () => undefined,
        (error: unknown) => this.logger.error(describeError(error)),
      )
      .finally(() => {
        this.polling = undefined;
        // Every claimed job may already have finished.
        if (this.backlog && this.active.size < CONCURRENCY) this.loop();
      });
  }
}
