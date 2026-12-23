import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { client, familyWorld, startApp, type TestApp } from '../health/world.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());

describe('doctors', () => {
  it('creates, edits, and removes a doctor that no visit refers to', async () => {
    const w = await familyWorld(t);
    const owner = client(t, w.owner);
    const url = `${w.base}/doctors`;
    const { body } = await owner
      .post(url, { name: 'Наталія', phone: '+380 00 111 22 33' })
      .expect(201);
    expect(body).toMatchObject({ clinic: null, archived: false });
    const { body: edited } = await owner
      .patch(`${url}/${body.id}`, { clinic: 'Клініка', phone: null })
      .expect(200);
    expect(edited).toMatchObject({ name: 'Наталія', clinic: 'Клініка', phone: null });
    await owner.del(`${url}/${body.id}`).expect(204);
    expect((await owner.get(url).expect(200)).body.doctors).toEqual([]);
  });

  it('only hides a doctor with visits and refuses to pick it again', async () => {
    const w = await familyWorld(t);
    const owner = client(t, w.owner);
    const url = `${w.base}/doctors`;
    const { body: doctor } = await owner.post(url, { name: 'Doctor' }).expect(201);
    const visit = { visitOn: '2026-01-02', doctorId: doctor.id };
    const { body: kept } = await owner.post(`${w.child}/visits`, visit).expect(201);
    await owner.del(`${url}/${doctor.id}`).expect(204);
    const { body } = await owner.get(url).expect(200);
    expect(body.doctors).toMatchObject([{ id: doctor.id, archived: true }]);
    await owner.post(`${w.child}/visits`, visit).expect(400);
    await owner.patch(`${w.child}/visits/${kept.id}`, visit).expect(200);
  });

  it('keeps families apart', async () => {
    const w = await familyWorld(t);
    const other = await familyWorld(t);
    const { body } = await client(t, w.owner)
      .post(`${w.base}/doctors`, { name: 'Doctor' })
      .expect(201);
    await client(t, other.owner).patch(`${other.base}/doctors/${body.id}`, {}).expect(404);
    await client(t, other.owner).del(`${other.base}/doctors/${body.id}`).expect(404);
  });
});
