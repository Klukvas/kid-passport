import { createPerson } from '../helpers/family.js';
import { table, type RouteFixture, type World } from './world.js';

const M = '/families/:familyId/members';
const parents = (status: number) => table(status, status, 403, 403, 404, 404, 404, 404, 401);

const aRelative = async ({ t, familyId }: World) => {
  const person = await createPerson(t, { familyId, role: 'RELATIVE' });
  return { itemId: person.membershipId! };
};

export default [
  { route: `GET ${M}`, expected: parents(200) },
  {
    route: `PATCH ${M}/:itemId`,
    paid: true,
    expected: parents(200),
    arrange: async (world) => ({
      params: await aRelative(world),
      body: { role: 'NANNY', accessExpiresAt: '2099-01-01T00:00:00Z' },
    }),
  },
  {
    route: `GET ${M}/:itemId/removal-preview`,
    expected: parents(200),
    arrange: async (world) => ({ params: await aRelative(world) }),
  },
  {
    route: `DELETE ${M}/:itemId`,
    expected: parents(200),
    arrange: async (world) => ({ params: await aRelative(world) }),
  },
  {
    route: 'POST /families/:familyId/leave',
    // Everyone but the owner.
    expected: table(403, 204, 204, 204, 404, 404, 404, 404, 401),
  },
] satisfies RouteFixture[];
