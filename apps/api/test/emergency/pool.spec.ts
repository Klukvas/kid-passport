import { ACCESS_HEADER } from '@kp/shared';
import { Client } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashToken } from '../../src/core/auth/tokens.js';
import { FamilyCryptoService } from '../../src/core/crypto/family-crypto.service.js';
import { isDatabaseBusy } from '../../src/core/prisma/prisma.service.js';
import { PublicService } from '../../src/features/emergency/public.service.js';
import { resetLimits } from '../helpers/auth.js';
import { openBlocker } from '../health/block.js';
import { seedAllergy, seedContact, seedLink } from '../health/seed.js';
import { client, familyWorld, startApp, type TestApp } from '../health/world.js';

const LOCK_MS = 1500;

let t: TestApp;
beforeAll(async () => {
  t = await startApp({ variables: { DB_LOCK_TIMEOUT_MS: String(LOCK_MS) } });
});
afterAll(() => t.close());
beforeEach(() => resetLimits(t));

async function scene() {
  const w = await familyWorld(t);
  await seedAllergy(t, w, w.owner.userId);
  await seedContact(t, w.familyId);
  const token = await seedLink(t, w);
  // A cold key cache: the page has to read the family key itself.
  t.app.get(FamilyCryptoService).evict(w.familyId);
  return { w, token };
}

const page = (token: string, ms = 6000) => request(t.server).get(`/e/${token}`).timeout(ms);
const signIn = (i: number) =>
  request(t.server)
    .post('/v1/auth/code')
    .send({ email: `p${i}@test.example`, locale: 'uk' })
    .timeout(15_000);

/** Sessions of the two pools of the application, as the database sees them. */
async function connections() {
  const rows = await t.prisma.$queryRaw<{ pool: string; total: number; busy: number }[]>`
    SELECT application_name AS pool, count(*)::int AS total,
      count(*) FILTER (WHERE state <> 'idle' AND pid <> pg_backend_pid())::int AS busy
    FROM pg_stat_activity
    WHERE datname = current_database() AND application_name LIKE 'kp-%'
    GROUP BY application_name ORDER BY application_name`;
  return Object.fromEntries(rows.map(({ pool, ...rest }) => [pool, rest]));
}

async function expectNoLeak() {
  const open = await connections();
  expect(open['kp-api']!.busy).toBe(0);
  expect(open['kp-api']!.total).toBeLessThanOrEqual(10);
  expect(open['kp-emergency']!.busy).toBe(0);
  expect(open['kp-emergency']!.total).toBeLessThanOrEqual(4);
}

describe('a locked table and more requests than the main pool holds', () => {
  it('audited reads fail in time while the page keeps answering', async () => {
    const { w, token } = await scene();
    const relative = client(t, w.relative);
    const blocker = await openBlocker(t);
    try {
      await blocker.query('LOCK TABLE audit_log IN ACCESS EXCLUSIVE MODE');
      const reads = Array.from({ length: 14 }, () =>
        Promise.resolve(relative.get(`${w.child}/allergies`).timeout(15_000)),
      );
      await blocker.waitForWaiter(Promise.all(reads));
      const asked = Date.now();
      await page(token).expect(200);
      expect(Date.now() - asked).toBeLessThan(4000);
      const answers = await Promise.all(reads);
      expect(answers.map((a) => a.status)).toEqual(Array(14).fill(503));
      expect(answers[0]!.body.error.code).toBe('UNAVAILABLE');
      expect(answers[0]!.body.allergies).toBeUndefined();
      await blocker.commit();
      await relative.get(`${w.child}/allergies`).expect(200);
      await page(token).expect(200);
      await expectNoLeak();
    } finally {
      await blocker.close();
    }
  });

  it('sign-in requests fail in time while the page keeps answering', async () => {
    const { token } = await scene();
    const blocker = await openBlocker(t);
    try {
      await blocker.query('LOCK TABLE rate_limit_buckets IN ACCESS EXCLUSIVE MODE');
      const codes = Array.from({ length: 14 }, (_, i) => Promise.resolve(signIn(i)));
      await blocker.waitForWaiter(Promise.all(codes));
      const asked = Date.now();
      await page(token).expect(200);
      expect(Date.now() - asked).toBeLessThan(4000);
      expect((await Promise.all(codes)).map((a) => a.status)).toEqual(Array(14).fill(503));
      await blocker.commit();
      expect((await signIn(99)).status).toBeLessThan(300);
      await page(token).expect(200);
      await expectNoLeak();
    } finally {
      await blocker.close();
    }
  });
});

describe('the pool of the emergency page', () => {
  it('serves the page when every connection of the main pool is taken', async () => {
    const { w, token } = await scene();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let taken = 0;
    const holders = Array.from({ length: 10 }, () =>
      t.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT 1`;
          taken += 1;
          await held;
        },
        { timeout: 40_000, maxWait: 10_000 },
      ),
    );
    try {
      await expect.poll(() => taken).toBe(10);
      const response = await page(token).expect(200);
      expect(response.text).toContain('tel:');
      // The guard itself gets no connection: still a clear "try again", not an internal error.
      const refused = await client(t, w.owner).get(w.base).timeout(15_000);
      expect(refused.status).toBe(503);
      expect(refused.body.error.code).toBe('UNAVAILABLE');
      expect(refused.headers['retry-after']).toBe('5');
    } finally {
      release();
      await Promise.all(holders);
    }
    await expect
      .poll(
        async () =>
          (await t.prisma.emergencyLink.findFirst({ where: { familyId: w.familyId } }))!.openCount,
      )
      .toBe(1);
  });

  it('counts and logs openings that arrive together', async () => {
    const { w, token } = await scene();
    const answers = await Promise.all(Array.from({ length: 200 }, () => page(token, 60_000)));
    expect(answers.map((a) => a.status)).toEqual(Array(200).fill(200));
    // How fast is not the question here, only that none is lost. On a slow machine part of the recording ends after the answers.
    const recorded = async () => [
      (await t.prisma.emergencyLink.findFirst({ where: { familyId: w.familyId } }))!.openCount,
      await t.prisma.auditLog.count({ where: { familyId: w.familyId } }),
    ];
    await expect.poll(recorded, { timeout: 28_000 }).toEqual([200, 200]);
  }, 90_000);
});

describe('long limits', () => {
  it('lets an erasure wait for a lock that an ordinary write gives up on', async () => {
    const w = await familyWorld(t);
    const blocker = await openBlocker(t);
    try {
      await blocker.query('SELECT id FROM families WHERE id = $1 FOR UPDATE', [w.familyId]);
      const withdrawal = Promise.resolve(
        client(t, w.owner)
          .post(`${w.base}/consents/HEALTH_DATA/withdraw`, { confirm: true })
          .timeout(15_000),
      );
      const write = await client(t, w.second).patch(w.base, { name: 'x' }).timeout(15_000);
      expect(write.status).toBe(503);
      expect(write.body.error.code).toBe('UNAVAILABLE');
      await blocker.commit();
      expect((await withdrawal).status).toBeLessThan(300);
    } finally {
      await blocker.close();
    }
  });

  it('confirms a write that was saved although the database got stuck right after it', async () => {
    const w = await familyWorld(t);
    const row = await openBlocker(t);
    const members = await openBlocker(t);
    try {
      await row.query('LOCK TABLE allergies IN EXCLUSIVE MODE');
      const write = Promise.resolve(
        client(t, w.owner).post(`${w.child}/allergies`, { allergen: 'x' }).timeout(15_000),
      );
      await row.waitForWaiter(write);
      const lock = members.query('LOCK TABLE memberships IN ACCESS EXCLUSIVE MODE');
      await new Promise((resolve) => setTimeout(resolve, 200));
      await row.commit();
      const answer = await write;
      await lock;
      expect(answer.status).toBe(201);
      // A header from before the write could make the device erase what it has just got.
      expect(answer.headers).not.toHaveProperty(ACCESS_HEADER.toLowerCase());
    } finally {
      await members.commit();
      await row.close();
      await members.close();
    }
    expect(await t.prisma.allergy.count({ where: { familyId: w.familyId } })).toBe(1);
  });

  it('does not take digits in an address or in data for a busy database', async () => {
    await request(t.server).get('/v1/nothing/57014').expect(404);
    const cast = t.prisma.$queryRawUnsafe(`SELECT 'P2024 57014 55P03'::int`);
    await expect(cast.catch(isDatabaseBusy)).resolves.toBe(false);
    const slow = t.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET LOCAL statement_timeout = 50');
      return tx.$queryRawUnsafe('SELECT 1 FROM pg_sleep(1)');
    });
    await expect(slow.catch(isDatabaseBusy)).resolves.toBe(true);
  });

  it('records the openings still in line before it shuts down', async () => {
    const own = await startApp();
    const w = await familyWorld(own);
    const link = await own.prisma.emergencyLink.findFirstOrThrow({
      where: { tokenHash: hashToken(await seedLink(own, w)) },
    });
    const observer = new Client({ connectionString: own.env.DATABASE_URL });
    await observer.connect();
    const service = own.app.get(PublicService, { strict: false });
    const openings = Array.from({ length: 80 }, () => service.recordOpening(link, '192.0.2.1'));
    await own.app.close();
    const { rows } = await observer.query(
      `SELECT "openCount" AS opened FROM emergency_links WHERE id = $1`,
      [link.id],
    );
    await observer.end();
    await Promise.all(openings);
    expect(rows).toEqual([{ opened: 80 }]);
  });
});
