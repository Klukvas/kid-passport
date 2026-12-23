import { createInvite } from '../invites/seed.js';
import { signedIn, table, type RouteFixture, type World } from './world.js';

const I = '/families/:familyId/invites';
const parents = (status: number) => table(status, status, 403, 403, 404, 404, 404, 404, 401);

const anInvite = async ({ t, familyId, owner }: World) =>
  createInvite(t, { familyId, createdById: owner.membershipId!, role: 'RELATIVE' });

export default [
  { route: `GET ${I}`, expected: parents(200) },
  {
    route: `POST ${I}`,
    paid: true,
    expected: parents(201),
    arrange: () => ({ body: { role: 'RELATIVE' } }),
  },
  {
    route: `DELETE ${I}/:itemId`,
    expected: parents(204),
    arrange: async (world) => ({ params: { itemId: (await anInvite(world)).id } }),
  },
  {
    route: 'POST /invites/preview',
    // Nobody can be invited to a family that is being purged.
    expected: { ...signedIn(200), purgingFamily: 404 },
    arrange: async (world) => ({ body: { token: (await anInvite(world)).token } }),
  },
  {
    route: 'POST /invites/accept',
    paid: true,
    // Members cannot join twice; a nanny whose term passed and a removed person can come back.
    expected: table(409, 409, 409, 409, 200, 200, 200, 404, 401),
    arrange: async (world) => ({
      body: { code: (await anInvite(world)).code, displayName: 'Guest' },
    }),
  },
] satisfies RouteFixture[];
