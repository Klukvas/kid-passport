import { randomUUID } from 'node:crypto';
import { ROW_LIMITS } from '@kp/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ChildPurger } from '../../src/core/registries/registries.js';
import { startApp, type TestApp } from '../helpers/app.js';
import { bearer, resetLimits } from '../helpers/auth.js';
import { createKeyedFamily, createPerson, type Person } from '../helpers/family.js';
import { grantHealth } from '../health/seed.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());

async function setup({ consent = true, country = 'UA' as 'UA' | 'PL' | null } = {}) {
  await resetLimits(t);
  const { familyId, childId } = await createKeyedFamily(t);
  await t.prisma.child.update({ where: { id: childId }, data: { calendarCountry: country } });
  const owner = await createPerson(t, { familyId, role: 'PARENT', isOwner: true });
  const second = await createPerson(t, { familyId, role: 'PARENT' });
  if (consent) {
    await grantHealth(t, familyId, owner.userId);
    await grantHealth(t, familyId, second.userId);
  }
  const url = `/v1/families/${familyId}/children/${childId}/vaccinations`;
  const get = (who: Person = owner) => request(t.server).get(url).set(bearer(who.token));
  const post = (path: string, body: object, who: Person = owner) =>
    request(t.server).post(`${url}${path}`).set(bearer(who.token)).send(body);
  const remove = (id: string, who: Person = owner) =>
    request(t.server).delete(`${url}/records/${id}`).set(bearer(who.token));
  const rows = () => t.prisma.vaccineRecord.findMany({ where: { childId } });
  return { familyId, childId, owner, second, url, get, post, remove, rows };
}

const item = (body: { items: { doseKey: string }[] }, key: string) =>
  body.items.find((i) => i.doseKey === key);

describe('calendar of a child', () => {
  it('lists the data versions with their sources', async () => {
    const { owner } = await setup();
    const { body } = await request(t.server)
      .get('/v1/calendars')
      .set(bearer(owner.token))
      .expect(200);
    expect(body.calendars.map((c: { id: string }) => c.id)).toEqual([
      'UA-2026-01-01',
      'PL-PSO-2026',
      'PL-PSO-2027',
    ]);
    expect(body.calendars[0].sources[0].url).toBe('https://zakon.rada.gov.ua/laws/show/z1159-11');
  });

  it('is empty until a country is chosen, then shows windows and states', async () => {
    const w = await setup({ country: null });
    expect((await w.get().expect(200)).body).toEqual({
      calendar: null,
      items: [],
      otherRecords: [],
      recommended: [],
    });
    await request(t.server)
      .put(`${w.url}/calendar`)
      .set(bearer(w.owner.token))
      .send({ country: 'PL' })
      .expect(200);
    const { body } = await w.get().expect(200);
    expect(body.calendar).toMatchObject({ country: 'PL', variant: 'base', variantChosen: false });
    // Born 2020-01-01: "6. rok życia" runs from the fifth birthday to the day before the sixth.
    expect(item(body, 'PL-MMR-2')).toMatchObject({
      from: '2025-01-01',
      to: '2025-12-31',
      state: 'earlier',
      record: null,
    });
    expect(item(body, 'PL-TD-B3')).toMatchObject({ state: 'upcoming' });
    expect(body.recommended.length).toBeGreaterThan(0);
    expect(Object.keys(body.recommended[0]).sort()).toEqual([
      'disease',
      'fromAge',
      'key',
      'needsConfirmation',
      'note',
    ]);
  });

  it('refuses a variant outside Poland and a version that does not have it', async () => {
    const w = await setup();
    const put = (body: object) =>
      request(t.server).put(`${w.url}/calendar`).set(bearer(w.owner.token)).send(body);
    await put({ country: 'UA', variant: '5w1' }).expect(400);
    await put({ country: 'PL', variant: '6w1-2p1', version: 'PL-PSO-2027' }).expect(400);
    await put({ country: 'PL', variant: '6w1-2p1' }).expect(200);
    const { body } = await w.get().expect(200);
    expect(body.calendar).toMatchObject({ variant: '6w1-2p1', pinnedVersion: null });
  });
});

describe('records', () => {
  it('marks a dose without a date, adds an own entry, edits and removes them', async () => {
    const w = await setup();
    const mark = await w.post('/records', { doseKey: 'UA-MMR-1' }).expect(201);
    expect(mark.body).toMatchObject({ doseKey: 'UA-MMR-1', kind: 'VACCINATION', doneOn: null });
    const own = await w
      .post('/records', { customName: 'Own entry', doneOn: '2024-05-01', note: 'Text' })
      .expect(201);
    const checkup = await w.post('/records', { doseKey: 'UA-CHK-5Y' }).expect(201);
    expect(checkup.body.kind).toBe('CHECKUP');
    const stored = await t.prisma.vaccineRecord.findUniqueOrThrow({ where: { id: own.body.id } });
    expect(Buffer.from(stored.customNameEnc!).includes('Own entry')).toBe(false);

    await w.post('/records', { doseKey: 'UA-MMR-1' }).expect(409);
    await request(t.server)
      .patch(`${w.url}/records/${mark.body.id}`)
      .set(bearer(w.owner.token))
      .send({ doneOn: '2021-02-03' })
      .expect(200);
    const { body } = await w.get().expect(200);
    expect(item(body, 'UA-MMR-1')).toMatchObject({
      state: 'done',
      record: { doneOn: '2021-02-03' },
    });
    expect(body.otherRecords).toHaveLength(1);
    await w.remove(mark.body.id).expect(204);
    await w.remove(mark.body.id).expect(404);
  });

  it('refuses unknown items, dates outside the life of the child and foreign documents', async () => {
    const w = await setup();
    const other = await createKeyedFamily(t);
    await w.post('/records', { doseKey: 'PL-MMR-1' }).expect(400);
    await w.post('/records', { doseKey: 'UA-MMR-1', doneOn: '2019-12-31' }).expect(400);
    await w.post('/records', { doseKey: 'UA-MMR-1', doneOn: '2099-01-01' }).expect(400);
    await w.post('/records', { doseKey: 'UA-MMR-1', customName: 'Both' }).expect(400);
    const sibling = randomUUID();
    await t.prisma.child.create({
      data: {
        id: sibling,
        familyId: w.familyId,
        firstNameEnc: new Uint8Array([1]),
        birthDate: new Date('2019-01-01'),
      },
    });
    for (const [familyId, childId] of [
      [other.familyId, other.childId],
      [w.familyId, sibling],
    ] as const) {
      const documentId = await seedDocument(familyId, childId);
      const response = await w.post('/records', { doseKey: 'UA-MMR-1', documentId }).expect(400);
      expect(response.body.error.fields).toEqual([{ path: 'documentId', code: 'invalid' }]);
    }
    const documentId = await seedDocument(w.familyId, w.childId);
    await w.post('/records', { doseKey: 'UA-MMR-1', documentId }).expect(201);
    expect(await w.rows()).toHaveLength(1);
  });

  it('stops at the common row limit', async () => {
    const w = await setup();
    await t.prisma.vaccineRecord.createMany({
      data: Array.from({ length: ROW_LIMITS.vaccineRecords - 1 }, () => ({
        id: randomUUID(),
        familyId: w.familyId,
        childId: w.childId,
        consentUserId: w.owner.userId,
        customNameEnc: new Uint8Array([1]),
      })),
    });
    const refused = await w.post('/records/bulk', { doseKeys: ['UA-MMR-1', 'UA-MMR-2'] });
    expect(refused.status).toBe(409);
    expect(refused.body.error.fields).toEqual([{ path: 'vaccineRecords', code: 'limit_reached' }]);
    await w.post('/records', { doseKey: 'UA-MMR-1' }).expect(201);
    await w.post('/records', { doseKey: 'UA-MMR-2' }).expect(409);
  });

  it('keeps a mark whose item left the calendar among the other records', async () => {
    const w = await setup();
    await w.post('/records', { doseKey: 'UA-MMR-1' }).expect(201);
    await t.prisma.child.update({ where: { id: w.childId }, data: { calendarCountry: 'PL' } });
    const { body } = await w.get().expect(200);
    expect(body.otherRecords.map((r: { doseKey: string }) => r.doseKey)).toEqual(['UA-MMR-1']);
  });
});

async function seedDocument(familyId: string, childId: string): Promise<string> {
  const fileId = randomUUID();
  await t.prisma.storedFile.create({
    data: {
      id: fileId,
      familyId,
      purpose: 'DOCUMENT',
      status: 'READY',
      storageKey: randomUUID(),
      mimeType: 'application/pdf',
      plainSize: 1,
      cipherSize: 1,
      salt: new Uint8Array(32),
    },
  });
  const id = randomUUID();
  await t.prisma.document.create({
    data: {
      id,
      familyId,
      childId,
      fileId,
      category: 'VACCINATION',
      titleEnc: new Uint8Array([1]),
      consentUserId: (await createPerson(t)).userId,
    },
  });
  return id;
}

describe('bulk mark', () => {
  const keys = ['UA-HEPB-1', 'UA-HEPB-2', 'UA-DTP-1', 'UA-CHK-2M'];

  it('marks everything asked without dates and allows removing single marks', async () => {
    const w = await setup();
    const { body } = await w.post('/records/bulk', { doseKeys: keys }).expect(201);
    expect(body.records).toHaveLength(4);
    expect(body.records.every((r: { doneOn: null }) => r.doneOn === null)).toBe(true);
    await w.remove(body.records[0].id).expect(204);
    expect(await w.rows()).toHaveLength(3);
    // Again: only the missing one is created.
    const again = await w.post('/records/bulk', { doseKeys: keys }).expect(201);
    expect(again.body.records.map((r: { doseKey: string }) => r.doseKey)).toEqual([
      body.records[0].doseKey,
    ]);
    await w.post('/records/bulk', { doseKeys: ['UA-MMR-1', 'UA-NOPE'] }).expect(400);
    expect(await w.rows()).toHaveLength(4);
  });

  it('refuses items whose time has not come', async () => {
    const w = await setup();
    await w.post('/records/bulk', { doseKeys: ['UA-HEPB-1', 'UA-TD-16Y'] }).expect(400);
    expect(await w.rows()).toHaveLength(0);
    // One by one it stays possible: a parent may know better.
    await w.post('/records', { doseKey: 'UA-TD-16Y' }).expect(201);
  });

  it('stays consistent under parallel marks and removals', async () => {
    const w = await setup();
    const first = await w.post('/records', { doseKey: 'UA-HEPB-1' }).expect(201);
    const results = await Promise.all([
      w.post('/records/bulk', { doseKeys: keys }),
      w.post('/records/bulk', { doseKeys: keys }, w.second),
      w.post('/records/bulk', { doseKeys: keys }),
      w.remove(first.body.id, w.second),
    ]);
    expect(results.map((r) => r.status)).toEqual([201, 201, 201, 204]);
    const stored = (await w.rows()).map((r) => r.doseKey!);
    expect(new Set(stored).size).toBe(stored.length);
    expect(stored).toEqual(expect.arrayContaining(keys.slice(1)));
  });
});

describe('consent and erasure', () => {
  it('writes nothing without consent and lets reading pass', async () => {
    const w = await setup({ consent: false });
    for (const [path, body] of [
      ['/records', { doseKey: 'UA-MMR-1' }],
      ['/records/bulk', { doseKeys: ['UA-MMR-1'] }],
    ] as const) {
      const response = await w.post(path, body).expect(409);
      expect(response.body.error.code).toBe('CONSENT_REQUIRED');
    }
    expect(await w.rows()).toEqual([]);
    await w.get().expect(200);
  });

  it('erases the records of the parent who withdraws, everything for the owner', async () => {
    const w = await setup();
    await w.post('/records', { doseKey: 'UA-MMR-1' }).expect(201);
    await w.post('/records', { doseKey: 'UA-MMR-2' }, w.second).expect(201);
    const withdraw = (who: Person) =>
      request(t.server)
        .post(`/v1/families/${w.familyId}/consents/HEALTH_DATA/withdraw`)
        .set(bearer(who.token))
        .send({ confirm: true })
        .expect(200);
    const second = await withdraw(w.second);
    expect(second.body.counts.vaccinations).toBe(1);
    expect((await w.rows()).map((r) => r.doseKey)).toEqual(['UA-MMR-1']);
    await withdraw(w.owner);
    expect(await w.rows()).toEqual([]);
  });

  it('removes records when the child is purged', async () => {
    const w = await setup();
    await w.post('/records/bulk', { doseKeys: ['UA-MMR-1'] }).expect(201);
    await t.prisma.$transaction((tx) =>
      t.app.get(ChildPurger).run(tx, { familyId: w.familyId, childId: w.childId }),
    );
    expect(await w.rows()).toEqual([]);
  });

  it('refuses writes for an archived child and hides one waiting for deletion', async () => {
    const w = await setup();
    await t.prisma.child.update({ where: { id: w.childId }, data: { status: 'ARCHIVED' } });
    await w.post('/records', { doseKey: 'UA-MMR-1' }).expect(402);
    await t.prisma.child.update({ where: { id: w.childId }, data: { status: 'DELETION_PENDING' } });
    await w.get().expect(404);
  });
});
