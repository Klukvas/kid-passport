import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../helpers/app.js';
import { MeService } from '../../src/features/me/me.service.js';
import { bearer } from '../helpers/auth.js';
import { later } from '../helpers/factories.js';
import { createKeyedFamily, createPerson, type Person } from '../helpers/family.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());

const as = (who: Person, method: 'get' | 'post' | 'put' | 'patch', path: string) =>
  request(t.server)[method](`/v1/me${path}`).set(bearer(who.token));

describe('profile', () => {
  it('changes preferences, never the e-mail', async () => {
    const person = await createPerson(t);
    const changed = await as(person, 'patch', '')
      .send({
        locale: 'pl',
        timezone: 'Europe/Warsaw',
        reminderTime: '08:30',
        marketingOptIn: true,
      })
      .expect(200);
    expect(changed.body).toEqual({
      id: person.userId,
      email: person.email,
      locale: 'pl',
      timezone: 'Europe/Warsaw',
      reminderTime: '08:30',
      marketingOptIn: true,
    });
    await as(person, 'patch', '').send({ email: 'other@test.example' }).expect(400);
    const off = await as(person, 'patch', '').send({ marketingOptIn: false }).expect(200);
    expect(off.body).toMatchObject({ marketingOptIn: false, email: person.email });
  });
});

describe('families of the user', () => {
  it('reports access and plan limits without any price', async () => {
    const free = await createKeyedFamily(t);
    const paid = await createKeyedFamily(t);
    await t.prisma.familyEntitlement.create({
      data: { familyId: paid.familyId, planKey: 'family', accessUntil: later() },
    });
    const person = await createPerson(t, {
      familyId: free.familyId,
      role: 'PARENT',
      isOwner: true,
    });
    await t.prisma.membership.create({
      data: { id: randomUUID(), familyId: paid.familyId, userId: person.userId, role: 'RELATIVE' },
    });

    const access = await as(person, 'get', '/access').expect(200);
    expect(access.body.families).toHaveLength(2);
    expect(access.body.families).toContainEqual({
      familyId: free.familyId,
      name: null,
      role: 'PARENT',
      isOwner: true,
      version: 1,
      expiresAt: null,
    });

    const { body } = await as(person, 'get', '/entitlements').expect(200);
    const byId = new Map(
      (body.families as { familyId: string }[]).map((family) => [family.familyId, family]),
    );
    expect(byId.get(free.familyId)).toMatchObject({
      plan: 'free',
      accessUntil: null,
      activeChildId: free.childId,
      limits: { activeChildren: 1, documents: 10 },
    });
    expect(byId.get(paid.familyId)).toMatchObject({
      plan: 'family',
      limits: { activeChildren: null, documents: null },
    });
    expect(JSON.stringify(body)).not.toMatch(/price|usd|currency/i);
  });
});

describe('entitlements of relatives and nannies', () => {
  it.each(['RELATIVE', 'NANNY'] as const)('hide the billing details from a %s', async (role) => {
    const { familyId, childId } = await createKeyedFamily(t);
    await t.prisma.familyEntitlement.create({
      data: { familyId, planKey: 'family', accessUntil: later(), doubleSubscription: true },
    });
    const parent = await createPerson(t, { familyId, role: 'PARENT', isOwner: true });
    const other = await createPerson(t, { familyId, role });
    const read = async (who: Person) =>
      (await as(who, 'get', '/entitlements').expect(200)).body.families[0];
    expect(await read(other)).toMatchObject({
      familyId,
      plan: 'family',
      activeChildId: childId,
      accessUntil: null,
      multipleSubscriptions: null,
    });
    expect(await read(parent)).toMatchObject({
      accessUntil: expect.any(String),
      multipleSubscriptions: true,
    });
  });
});

describe('push token', () => {
  it('moves to the user who registered it last', async () => {
    const first = await createPerson(t);
    const second = await createPerson(t);
    const body = { platform: 'ios', expoPushToken: 'ExponentPushToken[shared-phone]' };
    await as(first, 'put', '/devices/current').send(body).expect(200);
    await as(first, 'put', '/devices/current').send(body).expect(200);
    await as(second, 'put', '/devices/current').send(body).expect(200);
    const devices = await t.prisma.device.findMany({
      where: { userId: { in: [first.userId, second.userId] }, expoPushToken: { not: null } },
    });
    expect(devices.map((d) => [d.userId, d.sessionId])).toEqual([
      [second.userId, second.sessionId],
    ]);

    await request(t.server).post('/v1/auth/logout').set(bearer(second.token)).expect(200);
    expect(await t.prisma.device.count({ where: { sessionId: second.sessionId } })).toBe(0);
  });
});

describe('device and revocation', () => {
  const body = { platform: 'ios', expoPushToken: 'ExponentPushToken[revoked]' } as const;

  // The guard passed, then the session was revoked.
  it('registers no device on a revoked session', async () => {
    const person = await createPerson(t);
    await request(t.server).post('/v1/auth/logout').set(bearer(person.token)).expect(200);
    await expect(
      t.app.get(MeService).putDevice(person.userId, person.sessionId, body),
    ).rejects.toMatchObject({ code: 'SESSION_REVOKED' });
    expect(await t.prisma.device.count({ where: { sessionId: person.sessionId } })).toBe(0);
  });

  it('revokes a session and drops its device together or not at all', async () => {
    const person = await createPerson(t);
    await as(person, 'put', '/devices/current')
      .send({ platform: 'ios', expoPushToken: 'ExponentPushToken[atomic]' })
      .expect(200);
    await t.prisma.$executeRawUnsafe(`
      CREATE FUNCTION refuse_delete() RETURNS trigger LANGUAGE plpgsql
      AS $$ BEGIN RAISE EXCEPTION 'refused'; END $$`);
    await t.prisma.$executeRawUnsafe(
      'CREATE TRIGGER refuse BEFORE DELETE ON devices FOR EACH ROW EXECUTE FUNCTION refuse_delete()',
    );
    try {
      await request(t.server).post('/v1/auth/logout').set(bearer(person.token)).expect(500);
    } finally {
      await t.prisma.$executeRawUnsafe('DROP TRIGGER refuse ON devices');
      await t.prisma.$executeRawUnsafe('DROP FUNCTION refuse_delete');
    }
    const session = await t.prisma.session.findUniqueOrThrow({ where: { id: person.sessionId } });
    expect(session.revokedAt).toBeNull();
  });
});

describe('notices', () => {
  it('lists the own ones and marks them read once', async () => {
    const person = await createPerson(t);
    const id = randomUUID();
    await t.prisma.notice.create({
      data: { id, userId: person.userId, kind: 'test', params: { childId: id }, dedupeKey: id },
    });
    const list = async () => (await as(person, 'get', '/notices').expect(200)).body.notices;
    expect(await list()).toMatchObject([{ id, kind: 'test', readAt: null }]);
    await as(person, 'post', `/notices/${id}/read`).expect(200);
    const [read] = await list();
    await as(person, 'post', `/notices/${id}/read`).expect(200);
    expect((await list())[0].readAt).toBe(read.readAt);
  });
});
