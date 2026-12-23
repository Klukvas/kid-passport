import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedDoctor } from '../health/seed.js';
import { client, familyWorld, startApp, type FamilyWorld, type TestApp } from '../health/world.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());

async function seedDocument({ familyId, childId, owner }: FamilyWorld) {
  const fileId = randomUUID();
  const id = randomUUID();
  await t.prisma.storedFile.create({
    data: {
      id: fileId,
      familyId,
      purpose: 'DOCUMENT',
      storageKey: randomUUID(),
      mimeType: 'application/pdf',
      salt: new Uint8Array(32),
    },
  });
  await t.prisma.document.create({
    data: {
      id,
      familyId,
      childId,
      fileId,
      category: 'OTHER',
      titleEnc: new Uint8Array([1]),
      consentUserId: owner.userId,
    },
  });
  return id;
}

describe('visits', () => {
  it('creates, edits and lists newest first, with its documents', async () => {
    const w = await familyWorld(t);
    const owner = client(t, w.owner);
    const url = `${w.child}/visits`;
    const doctorId = await seedDoctor(t, w.familyId);
    const documentId = await seedDocument(w);
    const { body: old } = await owner.post(url, { visitOn: '2025-03-04' }).expect(201);
    const { body: visit } = await owner
      .post(url, {
        visitOn: '2026-03-04',
        visitTime: '10:30',
        doctorId,
        reason: 'Огляд',
        documentIds: [documentId],
      })
      .expect(201);
    expect(visit).toMatchObject({ doctorId, documentIds: [documentId], prescriptions: null });
    const { body: edited } = await client(t, w.second)
      .patch(`${url}/${visit.id}`, { prescriptions: 'Вітамін D', documentIds: [] })
      .expect(200);
    expect(edited).toMatchObject({ reason: 'Огляд', documentIds: [], visitTime: '10:30' });
    const { body } = await owner.get(url).expect(200);
    expect(body.visits.map((v: { id: string }) => v.id)).toEqual([visit.id, old.id]);
    expect((await owner.get(`${url}/${visit.id}`).expect(200)).body).toEqual(edited);
    const stored = await t.prisma.visit.findUniqueOrThrow({ where: { id: visit.id } });
    expect(stored.consentUserId).toBe(w.owner.userId);
    await owner.del(`${url}/${visit.id}`).expect(204);
    await owner.get(`${url}/${visit.id}`).expect(404);
  });

  it('checks the moments of the merged record', async () => {
    const w = await familyWorld(t);
    const owner = client(t, w.owner);
    const url = `${w.child}/visits`;
    const { body } = await owner
      .post(url, { visitOn: '2026-03-04', nextVisitOn: '2026-04-01' })
      .expect(201);
    const response = await owner.patch(`${url}/${body.id}`, { visitOn: '2026-05-01' }).expect(400);
    expect(response.body.error.fields).toEqual([{ path: 'nextVisitOn', code: 'invalid_date' }]);
  });

  it('refuses a doctor of another family and a document of another child', async () => {
    const w = await familyWorld(t, { paid: true });
    const other = await familyWorld(t);
    const owner = client(t, w.owner);
    const url = `${w.child}/visits`;
    const { body: sibling } = await owner
      .post(`${w.base}/children`, { firstName: 'Sibling', birthDate: '2021-01-01' })
      .expect(201);
    const foreign = [
      { doctorId: await seedDoctor(t, other.familyId) },
      { documentIds: [await seedDocument(other)] },
      { documentIds: [await seedDocument({ ...w, childId: sibling.id })] },
    ];
    const { body: visit } = await owner.post(url, { visitOn: '2026-01-01' }).expect(201);
    for (const reference of foreign) {
      await owner.post(url, { visitOn: '2026-01-01', ...reference }).expect(400);
      await owner.patch(`${url}/${visit.id}`, reference).expect(400);
    }
    expect(await t.prisma.visit.count({ where: { familyId: w.familyId } })).toBe(1);
    expect(await t.prisma.visitDocument.count({ where: { visitId: visit.id } })).toBe(0);
  });
});
