import request from 'supertest';
import { bearer } from '../helpers/auth.js';
import { seedContact, seedLink } from '../health/seed.js';
import { table, type RouteFixture, type World } from './world.js';

const F = '/families/:familyId/emergency-contacts';
const C = '/families/:familyId/children/:childId';
const readers = table(200, 200, 200, 200, 404, 404, 404, 404, 401);
const parents = (status: number) => table(status, status, 403, 403, 404, 404, 404, 404, 401);

const contact = async ({ t, familyId }: World) => ({ itemId: await seedContact(t, familyId) });

/** Made through the API by the owner; a purging family cannot make one any more. */
async function link({ t, actor, familyId, childId, owner }: World) {
  if (actor === 'purgingFamily') return { itemId: childId };
  const { body } = await request(t.server)
    .post(`/v1/families/${familyId}/children/${childId}/emergency-links`)
    .set(bearer(owner.token))
    .send({})
    .expect(201);
  return { itemId: (body as { id: string }).id };
}

export default [
  { route: `GET ${F}`, expected: readers },
  {
    route: `POST ${F}`,
    expected: parents(201),
    arrange: () => ({
      body: { name: 'Matrix', relationKey: 'other', phone: '+380000000000' },
    }),
  },
  {
    route: `PATCH ${F}/:itemId`,
    expected: parents(200),
    arrange: async (world) => ({ params: await contact(world), body: { name: 'Matrix' } }),
  },
  {
    route: `DELETE ${F}/:itemId`,
    expected: parents(204),
    arrange: async (world) => ({ params: await contact(world) }),
  },
  { route: `GET ${C}/emergency-card`, expected: readers },
  { route: `GET ${C}/emergency-links`, expected: parents(200) },
  { route: `POST ${C}/emergency-links`, expected: parents(201), arrange: () => ({ body: {} }) },
  {
    route: `GET ${C}/emergency-links/:itemId/token`,
    expected: parents(200),
    arrange: async (world) => ({ params: await link(world) }),
  },
  {
    route: `DELETE ${C}/emergency-links/:itemId`,
    expected: parents(204),
    arrange: async (world) => ({ params: await link(world) }),
  },
  {
    route: 'GET /e/:token',
    absolute: true,
    // Public: whoever holds the link gets the card, unless the family is being purged.
    expected: table(200, 200, 200, 200, 200, 200, 200, 404, 200),
    arrange: async (world) => ({ params: { token: await seedLink(world.t, world) } }),
  },
] satisfies RouteFixture[];
