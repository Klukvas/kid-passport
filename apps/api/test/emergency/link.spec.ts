import { type LoggerService } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { resetLimits } from '../helpers/auth.js';
import { openBlocker } from '../health/block.js';
import { seedAllergy, seedContact, seedMedication } from '../health/seed.js';
import { client, familyWorld, startApp, type FamilyWorld, type TestApp } from '../health/world.js';

const logged: string[] = [];
const collect = (...values: unknown[]) => void logged.push(values.map(String).join(' '));
const logger: LoggerService = { log: collect, warn: collect, error: collect };

let t: TestApp;
beforeAll(async () => {
  t = await startApp({ logger });
});
afterAll(() => t.close());
beforeEach(() => resetLimits(t));

async function makeLink(w: FamilyWorld, ttl?: string) {
  const { body } = await client(t, w.owner)
    .post(`${w.child}/emergency-links`, ttl ? { ttl } : {})
    .expect(201);
  return body as { id: string; token: string; url: string; expiresAt: string };
}

async function scene() {
  const w = await familyWorld(t);
  await client(t, w.owner).patch(w.child, { lastName: 'Surnamehidden' }).expect(200);
  await seedAllergy(t, w, w.owner.userId, 'Арахіс');
  await seedMedication(t, w, w.owner.userId, 'Цетиризин');
  await seedContact(t, w.familyId, { name: 'Оксана', phone: '+380 (00) 000-00-00' });
  await client(t, w.owner).put(`${w.child}/blood-group`, { bloodGroup: 'A+' }).expect(200);
  await client(t, w.owner).put(`${w.child}/notes`, { notes: 'Secretnote' }).expect(200);
  return { w, link: await makeLink(w) };
}

const open = (token: string, headers: Record<string, string> = {}, query = '') =>
  request(t.server).get(`/e/${token}${query}`).set(headers);
const stored = (id: string) => t.prisma.emergencyLink.findUniqueOrThrow({ where: { id } });
const withoutNonce = (html: string) => html.replace(/nonce="[^"]+"/g, '');
const openings = (familyId: string) =>
  t.prisma.auditLog.count({ where: { familyId, action: 'EMERGENCY_LINK_OPENED' } });

describe('managing links', () => {
  it('creates with a default term, shows the same token again and revokes', async () => {
    const { w, link } = await scene();
    expect(link.token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(link.url).toBe(`https://web.test/e/${link.token}`);
    expect(Date.parse(link.expiresAt) - Date.now()).toBeGreaterThan(29 * 86_400_000);
    const day = await makeLink(w, '24h');
    expect(Date.parse(day.expiresAt) - Date.now()).toBeLessThanOrEqual(86_400_000);

    const owner = client(t, w.owner);
    const url = `${w.child}/emergency-links`;
    const again = await owner.get(`${url}/${link.id}/token`).expect(200);
    expect(again.body).toEqual({ token: link.token, url: link.url });
    const { body } = await owner.get(url).expect(200);
    expect(body.links).toHaveLength(2);
    expect(JSON.stringify(body)).not.toContain(link.token);

    await owner.del(`${url}/${link.id}`).expect(204);
    await owner.del(`${url}/${link.id}`).expect(204);
    await owner.get(`${url}/${link.id}/token`).expect(404);
    const actions = await t.prisma.auditLog.findMany({
      where: { familyId: w.familyId, targetId: link.id },
    });
    expect(actions.map((a) => a.action).sort()).toEqual([
      'EMERGENCY_LINK_CREATED',
      'EMERGENCY_LINK_REVOKED',
    ]);
    const views = await t.prisma.auditLog.count({
      where: { familyId: w.familyId, target: 'emergencyLink', action: 'SECTION_VIEWED' },
    });
    expect(views).toBe(1);
  });
});

describe('public page', () => {
  it('shows only the allowed fields, with the headers and no script', async () => {
    const { link } = await scene();
    const response = await open(link.token).expect(200);
    const html = response.text;
    for (const shown of ['Test child', 'Арахіс', 'Цетиризин', 'A (II) Rh+', 'Оксана']) {
      expect(html).toContain(shown);
    }
    expect(html).toContain('href="tel:+380000000000"');
    for (const hidden of [
      'Surnamehidden',
      'Secretnote',
      '2020',
      '<script',
      '<img',
      'javascript:',
    ]) {
      expect(html).not.toContain(hidden);
    }
    const nonce = /<style nonce="([^"]+)">/.exec(html)![1]!;
    expect(response.headers).toMatchObject({
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      'x-robots-tag': 'noindex, nofollow',
      'x-content-type-options': 'nosniff',
      'content-security-policy': `default-src 'none'; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    });
    expect(response.headers.etag).toBeUndefined();
    expect(html).not.toMatch(/ style=|\son\w+=/);
  });

  it.each([
    ['uk', 'uk-UA,uk;q=0.9,en;q=0.5', '', 'Алергії'],
    ['pl', 'pl-PL', '', 'Alergie'],
    ['en', 'fr;q=0.9,en;q=0.8', '', 'Allergies'],
    ['uk', 'de', '', 'Алергії'],
    ['pl', 'en', '?lang=pl', 'Alergie'],
  ])('answers in %s for "%s" %s', async (locale, header, query, word) => {
    const { link } = await scene();
    const { text } = await open(link.token, { 'Accept-Language': header }, query).expect(200);
    expect(text).toContain(`<html lang="${locale}">`);
    expect(text).toContain(word);
    for (const other of ['uk', 'pl', 'en'].filter((l) => l !== locale)) {
      expect(text).toContain(`href="?lang=${other}"`);
    }
  });

  it('escapes hostile text everywhere', async () => {
    const w = await familyWorld(t);
    const owner = client(t, w.owner);
    const hostile = `<script>x()</script>"'&`;
    await owner.patch(w.child, { firstName: hostile }).expect(200);
    await owner
      .post(`${w.child}/allergies`, { allergen: hostile, reaction: hostile, action: '$& $1 {{x}}' })
      .expect(201);
    await owner.post(`${w.child}/medications`, { name: hostile, dosage: hostile }).expect(201);
    await owner
      .post(`${w.base}/emergency-contacts`, {
        name: hostile,
        relationKey: 'other',
        phone: '+1 (2) 3-4',
      })
      .expect(201);
    const { token } = await makeLink(w);
    const { text } = await open(token).expect(200);
    expect(text).not.toContain('<script');
    expect(text).toContain('&lt;script&gt;x()&lt;/script&gt;&quot;&#39;&amp;');
    expect(text).toContain('$&amp; $1 {{x}}');
    expect(text).toContain('href="tel:+1234"');
  });

  it('gives one identical page for every dead link', async () => {
    const dead: string[] = [];
    const change = async (apply: (w: FamilyWorld, id: string) => Promise<unknown>) => {
      const { w, link } = await scene();
      await apply(w, link.id);
      dead.push(link.token);
    };
    const link = (id: string, data: object) =>
      t.prisma.emergencyLink.update({ where: { id }, data });
    await change((_, id) => link(id, { revokedAt: new Date() }));
    await change((_, id) => link(id, { expiresAt: new Date(Date.now() - 1000) }));
    for (const status of ['DELETION_PENDING', 'PURGING'] as const) {
      await change((w) => t.prisma.child.update({ where: { id: w.childId }, data: { status } }));
    }
    await change((w) =>
      t.prisma.family.update({ where: { id: w.familyId }, data: { status: 'PURGING' } }),
    );
    await resetLimits(t);
    const pages = [];
    for (const token of ['A'.repeat(22), 'short', ...dead]) {
      const response = await open(token).expect(404);
      expect(response.headers['x-robots-tag']).toBe('noindex, nofollow');
      pages.push(withoutNonce(response.text));
    }
    expect(new Set(pages).size).toBe(1);
  });

  it('still opens for an archived child and after a withdrawal', async () => {
    const { w, link } = await scene();
    await t.prisma.child.update({ where: { id: w.childId }, data: { status: 'ARCHIVED' } });
    await client(t, w.owner)
      .post(`${w.base}/consents/HEALTH_DATA/withdraw`, { confirm: true })
      .expect(200);
    const { text } = await open(link.token).expect(200);
    expect(text).not.toContain('Арахіс');
    expect(text).toContain('Оксана');
  });

  it('counts openings by GET, not by HEAD', async () => {
    const { w, link } = await scene();
    const head = await request(t.server).head(`/e/${link.token}`).expect(200);
    expect(head.text).toBeFalsy();
    expect(await stored(link.id)).toMatchObject({ openCount: 0, lastOpenedAt: null });
    expect(await openings(w.familyId)).toBe(0);
    await open(link.token).expect(200);
    await open(link.token).expect(200);
    expect((await stored(link.id)).openCount).toBe(2);
    expect(await openings(w.familyId)).toBe(2);
  });

  it('never writes the token to the log', async () => {
    const { link } = await scene();
    logged.length = 0;
    await open(link.token).expect(200);
    await open(link.token, {}, '?lang=pl').expect(200);
    await request(t.server).get(`/e/${link.token}/more`).expect(404);
    await request(t.server).get(`/v1/e/${link.token}`).expect(404);
    await expect.poll(() => logged.length).toBeGreaterThanOrEqual(4);
    expect(logged.join('\n')).not.toContain(link.token);
  });
});

describe('limits', () => {
  it('refuses unknown tokens above the limit and never a working link', async () => {
    const { w, link } = await scene();
    await resetLimits(t);
    const unknown = () => open('B'.repeat(22));
    for (let i = 0; i < 10; i += 1) await unknown().expect(404);
    const refused = await unknown().expect(429);
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
    for (let i = 0; i < 65; i += 1) await open(link.token).expect(200);
    await request(t.server).head(`/e/${link.token}`).expect(200);
    expect((await stored(link.id)).openCount).toBe(65);
    expect(await openings(w.familyId)).toBe(65);
    // Above 60 a minute the card is still served; only a signal is raised.
    expect(logged.join('\n')).toContain('emergency_rate_exceeded');
  });

  it('does not count junk requests against working links', async () => {
    const { link } = await scene();
    await resetLimits(t);
    for (let i = 0; i < 70; i += 1) await open('D'.repeat(22));
    const before = await t.prisma.rateLimitBucket.findMany();
    await open(link.token).expect(200);
    const added = (await t.prisma.rateLimitBucket.findMany()).filter(
      (bucket) => !before.some((old) => old.key === bucket.key),
    );
    expect(added.map((bucket) => bucket.hits.length)).toEqual([1]);
  });
});

/** The card is more important than the accounting (plan 2.9). */
describe('failing accounting', () => {
  const sql = (statement: string) => t.prisma.$executeRawUnsafe(statement);
  const breakTable = async (table: string, event: string) => {
    await sql(`CREATE OR REPLACE FUNCTION kp_test_fail() RETURNS trigger LANGUAGE plpgsql
      AS $$ BEGIN RAISE EXCEPTION 'broken'; END $$`);
    await sql(`CREATE TRIGGER kp_test_fail BEFORE ${event} ON ${table}
      FOR EACH ROW EXECUTE FUNCTION kp_test_fail()`);
    return () => sql(`DROP TRIGGER kp_test_fail ON ${table}`);
  };

  it('serves the card when the limiter is broken, also for unknown tokens', async () => {
    const { link } = await scene();
    await sql('ALTER TABLE rate_limit_buckets RENAME TO rate_limit_buckets_gone');
    try {
      await open(link.token).expect(200);
      await open('C'.repeat(22)).expect(404);
    } finally {
      await sql('ALTER TABLE rate_limit_buckets_gone RENAME TO rate_limit_buckets');
    }
  });

  it('serves the card when the counter fails, and still logs', async () => {
    const { w, link } = await scene();
    const repair = await breakTable('emergency_links', 'UPDATE');
    try {
      await open(link.token).expect(200);
    } finally {
      await repair();
    }
    expect((await stored(link.id)).openCount).toBe(0);
    expect(await openings(w.familyId)).toBe(1);
  });

  it('serves the card when the log fails, and still counts', async () => {
    const { w, link } = await scene();
    const repair = await breakTable('audit_log', 'INSERT');
    try {
      await open(link.token).expect(200);
    } finally {
      await repair();
    }
    expect((await stored(link.id)).openCount).toBe(1);
    expect(await openings(w.familyId)).toBe(0);
  });

  it('keeps the API usable while many openings wait for a locked limiter', async () => {
    const { w, link } = await scene();
    const blocker = await openBlocker(t);
    try {
      await blocker.query('LOCK TABLE rate_limit_buckets IN ACCESS EXCLUSIVE MODE');
      const started = Date.now();
      // More than the pool holds, for working links and unknown tokens alike.
      const opens = Array.from({ length: 30 }, (_, i) =>
        Promise.resolve(open(i % 2 ? link.token : 'E'.repeat(22))),
      );
      await blocker.waitForWaiter(Promise.all(opens));
      const asked = Date.now();
      await client(t, w.owner).get(w.child).timeout(4000).expect(200);
      expect(Date.now() - asked).toBeLessThan(2000);
      const statuses = (await Promise.all(opens)).map((response) => response.status);
      expect(statuses).toEqual(Array.from({ length: 30 }, (_, i) => (i % 2 ? 200 : 404)));
      expect(Date.now() - started).toBeLessThan(8000);
    } finally {
      await blocker.close();
    }
  });

  it('serves the card when the counter hangs', async () => {
    const { link } = await scene();
    let release!: () => void;
    let locked!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const isLocked = new Promise<void>((resolve) => (locked = resolve));
    const blocker = t.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM emergency_links WHERE id = ${link.id}::uuid FOR UPDATE`;
        locked();
        await held;
      },
      { timeout: 15_000 },
    );
    await isLocked;
    const started = Date.now();
    await open(link.token).expect(200);
    expect(Date.now() - started).toBeLessThan(5000);
    release();
    await blocker;
  });
});
