import { grantHealth, seedVisit } from '../health/seed.js';
import { table, type RouteFixture, type World } from './world.js';

const V = '/families/:familyId/children/:childId/visits';
const parents = (status: number) => table(status, status, 403, 403, 404, 404, 404, 404, 401);

async function consented({ t, familyId, self }: World) {
  if (self) await grantHealth(t, familyId, self.userId).catch(() => undefined);
}
const item = async ({ t, familyId, childId, owner }: World) => ({
  itemId: await seedVisit(t, { familyId, childId }, owner.userId),
});

export default [
  { route: `GET ${V}`, expected: parents(200) },
  {
    route: `GET ${V}/:itemId`,
    expected: parents(200),
    arrange: async (world) => ({ params: await item(world) }),
  },
  {
    route: `POST ${V}`,
    expected: parents(201),
    arrange: async (world) => {
      await consented(world);
      return { body: { visitOn: '2026-05-01' } };
    },
  },
  {
    route: `PATCH ${V}/:itemId`,
    expected: parents(200),
    arrange: async (world) => {
      await consented(world);
      return { params: await item(world), body: { reason: 'Matrix' } };
    },
  },
  {
    route: `DELETE ${V}/:itemId`,
    expected: parents(204),
    arrange: async (world) => ({ params: await item(world) }),
  },
] satisfies RouteFixture[];
