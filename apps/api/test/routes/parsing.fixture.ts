import { grant, jpeg, seedDocument } from '../documents/support.js';
import { grantHealth } from '../health/seed.js';
import { table, type RouteFixture, type World } from './world.js';

const F = '/families/:familyId';
const P = `${F}/children/:childId/documents/:itemId/parse`;
const parents = (status: number) => table(status, status, 403, 403, 404, 404, 404, 404, 401);

const item = async ({ t, familyId, childId, owner }: World) => ({
  itemId: (await seedDocument(t, { familyId, childId }, owner.userId, { content: jpeg() })).id,
});

export default [
  { route: `GET ${F}/parsing`, expected: parents(200) },
  {
    route: `POST ${P}`,
    paid: true,
    expected: parents(200),
    arrange: async (world) => {
      const { t, familyId, self } = world;
      if (self) {
        await grant(t, familyId, self.userId, 'DOCUMENT_PARSING').catch(() => undefined);
      }
      return { params: await item(world) };
    },
  },
  {
    route: `POST ${P}/confirm`,
    expected: parents(200),
    arrange: async (world) => {
      const { t, familyId, self } = world;
      if (self) await grantHealth(t, familyId, self.userId).catch(() => undefined);
      return { params: await item(world), body: { visitOn: '2026-05-01' } };
    },
  },
] satisfies RouteFixture[];
