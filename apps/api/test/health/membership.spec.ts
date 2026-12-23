import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer } from '../helpers/auth.js';
import { openBlocker } from './block.js';
import { JPEG, multipart, seedContact, seedDoctor, seedVisit } from './seed.js';
import { client, familyWorld, startApp, type FamilyWorld, type TestApp } from './world.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());

type Call = (w: FamilyWorld) => PromiseLike<{ status: number }>;
const by = (w: FamilyWorld) => client(t, w.second);
const link = async (w: FamilyWorld) => {
  const { body } = await client(t, w.owner).post(`${w.child}/emergency-links`).expect(201);
  return (body as { id: string }).id;
};

/** Every kind of write of the package, sent by the second parent. */
const writes: [string, (w: FamilyWorld) => Promise<Call>][] = [
  ['a new link', async () => (w) => by(w).post(`${w.child}/emergency-links`)],
  [
    'a link revocation',
    async (w) => {
      const id = await link(w);
      return () => by(w).del(`${w.child}/emergency-links/${id}`);
    },
  ],
  ['a new allergy', async () => (w) => by(w).post(`${w.child}/allergies`, { allergen: 'x' })],
  ['a blood group', async () => (w) => by(w).put(`${w.child}/blood-group`, { bloodGroup: 'A+' })],
  [
    'a visit removal',
    async (w) => {
      const id = await seedVisit(t, w, w.owner.userId);
      return () => by(w).del(`${w.child}/visits/${id}`);
    },
  ],
  [
    'a new contact',
    async () => (w) =>
      by(w).post(`${w.base}/emergency-contacts`, {
        name: 'x',
        relationKey: 'other',
        phone: '+380000000000',
      }),
  ],
  [
    'a contact removal',
    async (w) => {
      const id = await seedContact(t, w.familyId);
      return () => by(w).del(`${w.base}/emergency-contacts/${id}`);
    },
  ],
  ['a new doctor', async () => (w) => by(w).post(`${w.base}/doctors`, { name: 'x' })],
  [
    'a doctor edit',
    async (w) => {
      const id = await seedDoctor(t, w.familyId);
      return () => by(w).patch(`${w.base}/doctors/${id}`, { name: 'y' });
    },
  ],
  [
    'a photo',
    async () => (w) => {
      const { type, body } = multipart(JPEG);
      return request(t.server)
        .put(`${w.child}/photo`)
        .set(bearer(w.second.token))
        .set('Content-Type', type)
        .send(body);
    },
  ],
  [
    'a new child',
    async () => (w) =>
      by(w).post(`${w.base}/children`, { firstName: 'x', birthDate: '2022-01-01' }),
  ],
  ['a child edit', async () => (w) => by(w).patch(w.child, { firstName: 'y' })],
  ['the family name', async () => (w) => by(w).patch(w.base, { name: 'y' })],
];

/** What the tables of the package hold, to show that nothing changed. */
async function snapshot({ familyId }: FamilyWorld) {
  const where = { familyId };
  return {
    family: await t.prisma.family.findUnique({ where: { id: familyId } }),
    children: await t.prisma.child.findMany({ where }),
    allergies: await t.prisma.allergy.findMany({ where }),
    visits: await t.prisma.visit.findMany({ where }),
    contacts: await t.prisma.emergencyContact.findMany({ where }),
    doctors: await t.prisma.doctor.findMany({ where }),
    links: await t.prisma.emergencyLink.findMany({ where }),
  };
}

const changes = {
  removal: [`status = 'REMOVED', "endedAt" = now()`, 404],
  'role change': [`role = 'RELATIVE'`, 403],
} as const;

describe.each(Object.entries(changes))('a %s committed after the guard', (_, [set, status]) => {
  it.each(writes)('stops %s', async (_name, prepare) => {
    const w = await familyWorld(t, { paid: true });
    const call = await prepare(w);
    const before = await snapshot(w);
    const blocker = await openBlocker(t);
    try {
      await blocker.query('SELECT id FROM families WHERE id = $1 FOR UPDATE', [w.familyId]);
      const response = Promise.resolve(call(w));
      await blocker.waitForWaiter(response);
      await blocker.query(`UPDATE memberships SET ${set} WHERE id = $1`, [w.second.membershipId]);
      await blocker.commit();
      expect((await response).status).toBe(status);
      expect(await snapshot(w)).toEqual(before);
    } finally {
      await blocker.close();
    }
  });
});

describe('lock order', () => {
  it('lets a family edit and a change that holds the family both finish', async () => {
    const w = await familyWorld(t);
    const blocker = await openBlocker(t);
    try {
      // The order of a consent withdrawal: the family, then the membership.
      await blocker.query('SELECT id FROM families WHERE id = $1 FOR NO KEY UPDATE', [w.familyId]);
      const response = Promise.resolve(by(w).patch(w.base, { name: 'Family', displayName: 'Dad' }));
      await blocker.waitForWaiter(response);
      await blocker.query('SELECT id FROM memberships WHERE id = $1 FOR SHARE', [
        w.second.membershipId,
      ]);
      await blocker.commit();
      expect((await response).status).toBe(200);
    } finally {
      await blocker.close();
    }
  });
});
