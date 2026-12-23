import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { client, familyWorld, startApp, type TestApp } from '../health/world.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());

const child = { firstName: 'Ярема', birthDate: '2021-02-03' };
const garbage = new Uint8Array([9, 9, 9]);

describe('reading by role', () => {
  it('gives parents the detail and others the summary', async () => {
    const w = await familyWorld(t);
    const { body: detail } = await client(t, w.owner).get(w.child).expect(200);
    expect(detail).toMatchObject({ birthDate: '2020-01-01', bloodGroup: null, writable: true });
    for (const who of [w.relative, w.nanny]) {
      const { body } = await client(t, who).get(w.child).expect(200);
      expect(Object.keys(body).sort()).toEqual(
        ['age', 'firstName', 'hasPhoto', 'id', 'status', 'writable'].sort(),
      );
      const list = await client(t, who).get(`${w.base}/children`).expect(200);
      expect(list.body.children).toEqual([body]);
    }
  });

  it('does not decrypt what the role may not see', async () => {
    const w = await familyWorld(t);
    await t.prisma.child.update({
      where: { id: w.childId },
      data: { lastNameEnc: garbage, bloodGroupEnc: garbage, notesEnc: garbage },
    });
    await client(t, w.relative).get(w.child).expect(200);
    await client(t, w.nanny).get(`${w.base}/children`).expect(200);
    await client(t, w.owner).get(w.child).expect(500);
  });

  it('logs the view of a profile that holds health data', async () => {
    const w = await familyWorld(t);
    await client(t, w.owner).get(w.child).expect(200);
    expect(await t.prisma.auditLog.count({ where: { familyId: w.familyId } })).toBe(0);
    await client(t, w.owner).put(`${w.child}/blood-group`, { bloodGroup: 'AB-' }).expect(200);
    await client(t, w.owner).get(`${w.base}/children`).expect(200);
    const log = await t.prisma.auditLog.findMany({ where: { familyId: w.familyId } });
    expect(log).toMatchObject([{ target: 'profile', childId: w.childId }]);
  });

  it('leaves a child that waits for deletion out', async () => {
    const w = await familyWorld(t);
    await t.prisma.child.update({ where: { id: w.childId }, data: { status: 'DELETION_PENDING' } });
    const { body } = await client(t, w.owner).get(`${w.base}/children`).expect(200);
    expect(body.children).toEqual([]);
    await client(t, w.owner).get(w.child).expect(404);
  });
});

describe('creating and editing', () => {
  it('holds the free plan to one active child under parallel requests', async () => {
    const w = await familyWorld(t);
    await t.prisma.child.delete({ where: { id: w.childId } });
    const responses = await Promise.all(
      Array.from({ length: 6 }, () => client(t, w.owner).post(`${w.base}/children`, child)),
    );
    expect(responses.map((r) => r.status).sort()).toEqual([201, 402, 402, 402, 402, 402]);
    expect(responses.find((r) => r.status === 402)!.body.error.code).toBe('PLAN_LIMIT');
    expect(await t.prisma.child.count({ where: { familyId: w.familyId } })).toBe(1);
  });

  it('validates the body and the merged calendar', async () => {
    const w = await familyWorld(t, { paid: true });
    const owner = client(t, w.owner);
    const invalid = await owner
      .post(`${w.base}/children`, { ...child, birthDate: '2090-01-01' })
      .expect(400);
    expect(invalid.body.error.fields).toEqual([{ path: 'birthDate', code: 'date_in_future' }]);
    const { body } = await owner
      .post(`${w.base}/children`, { ...child, calendarCountry: 'PL', calendarVariant: '5w1' })
      .expect(201);
    const url = `${w.base}/children/${body.id}`;
    await owner.patch(url, { calendarCountry: 'UA' }).expect(400);
    const { body: moved } = await owner
      .patch(url, { calendarCountry: 'UA', calendarVariant: null, lastName: 'Тест' })
      .expect(200);
    expect(moved).toMatchObject({ calendarCountry: 'UA', lastName: 'Тест', firstName: 'Ярема' });
  });

  it('keeps the blood group editable for an inactive child, not the profile or notes', async () => {
    const w = await familyWorld(t, { paid: true });
    const owner = client(t, w.owner);
    const { body } = await owner.post(`${w.base}/children`, child).expect(201);
    await t.prisma.familyEntitlement.delete({ where: { familyId: w.familyId } });
    const url = `${w.base}/children/${body.id}`;
    const { body: updated } = await owner
      .put(`${url}/blood-group`, { bloodGroup: 'O-' })
      .expect(200);
    expect(updated).toMatchObject({ bloodGroup: 'O-', writable: false });
    await owner.put(`${url}/notes`, { notes: 'x' }).expect(402);
    await owner.patch(url, { firstName: 'x' }).expect(402);
  });
});
