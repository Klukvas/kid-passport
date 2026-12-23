import { randomUUID } from 'node:crypto';
import { ROW_LIMITS } from '@kp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { client, familyWorld, startApp, type FamilyWorld, type TestApp } from './world.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());

const garbage = new Uint8Array([1]);
const copies = <T>(count: number, row: () => T) => Array.from({ length: count }, row);
const owned = (w: FamilyWorld) => ({
  familyId: w.familyId,
  childId: w.childId,
  consentUserId: w.owner.userId,
});

interface Case {
  limit: number;
  path: (w: FamilyWorld) => string;
  body: object;
  fill: (w: FamilyWorld, count: number) => Promise<unknown>;
}

const links: Case = {
  limit: 20,
  path: (w) => `${w.child}/emergency-links`,
  body: {},
  fill: (w, n) =>
    t.prisma.emergencyLink.createMany({
      data: copies(n, () => ({
        id: randomUUID(),
        familyId: w.familyId,
        childId: w.childId,
        tokenHash: new Uint8Array(Buffer.from(randomUUID())),
        tokenEnc: garbage,
        expiresAt: new Date(Date.now() + 3_600_000),
      })),
    }),
};

const cases: [keyof typeof ROW_LIMITS, Case][] = [
  [
    'allergies',
    {
      limit: 100,
      path: (w) => `${w.child}/allergies`,
      body: { allergen: 'x' },
      fill: (w, n) =>
        t.prisma.allergy.createMany({
          data: copies(n, () => ({ id: randomUUID(), ...owned(w), allergenEnc: garbage })),
        }),
    },
  ],
  [
    'medications',
    {
      limit: 100,
      path: (w) => `${w.child}/medications`,
      body: { name: 'x' },
      fill: (w, n) =>
        t.prisma.medication.createMany({
          data: copies(n, () => ({ id: randomUUID(), ...owned(w), nameEnc: garbage })),
        }),
    },
  ],
  [
    'conditions',
    {
      limit: 100,
      path: (w) => `${w.child}/conditions`,
      body: { text: 'x' },
      fill: (w, n) =>
        t.prisma.healthCondition.createMany({
          data: copies(n, () => ({ id: randomUUID(), ...owned(w), textEnc: garbage })),
        }),
    },
  ],
  [
    'visits',
    {
      limit: 2000,
      path: (w) => `${w.child}/visits`,
      body: { visitOn: '2026-01-01' },
      fill: (w, n) =>
        t.prisma.visit.createMany({
          data: copies(n, () => ({
            id: randomUUID(),
            ...owned(w),
            visitOn: new Date('2025-01-01'),
          })),
        }),
    },
  ],
  [
    'doctors',
    {
      limit: 200,
      path: (w) => `${w.base}/doctors`,
      body: { name: 'x' },
      fill: (w, n) =>
        t.prisma.doctor.createMany({
          data: copies(n, () => ({ id: randomUUID(), familyId: w.familyId, nameEnc: garbage })),
        }),
    },
  ],
  [
    'emergencyContacts',
    {
      limit: 50,
      path: (w) => `${w.base}/emergency-contacts`,
      body: { name: 'x', relationKey: 'other', phone: '+380000000000' },
      fill: (w, n) =>
        t.prisma.emergencyContact.createMany({
          data: copies(n, () => ({
            id: randomUUID(),
            familyId: w.familyId,
            relationKey: 'other',
            nameEnc: garbage,
            phoneEnc: garbage,
          })),
        }),
    },
  ],
  ['activeEmergencyLinks', links],
];

describe('row limits', () => {
  it.each(cases)('holds %s under parallel requests', async (name, { limit, path, body, fill }) => {
    expect(ROW_LIMITS[name]).toBe(limit);
    const w = await familyWorld(t);
    await fill(w, limit - 1);
    const owner = client(t, w.owner);
    const responses = await Promise.all([1, 2, 3].map(() => owner.post(path(w), body)));
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(responses.find((r) => r.status === 409)!.body.error).toMatchObject({
      code: 'CONFLICT',
      fields: [{ path: name, code: 'limit_reached' }],
    });
  });

  it('counts only links that still work', async () => {
    const w = await familyWorld(t);
    const owner = client(t, w.owner);
    await links.fill(w, links.limit);
    const url = `${w.child}/emergency-links`;
    await owner.post(url).expect(409);
    const [first, second] = await t.prisma.emergencyLink.findMany({
      where: { familyId: w.familyId },
      take: 2,
    });
    await owner.del(`${url}/${first!.id}`).expect(204);
    await t.prisma.emergencyLink.update({
      where: { id: second!.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await owner.post(url).expect(201);
    await owner.post(url).expect(201);
    await owner.post(url).expect(409);
  });
});
