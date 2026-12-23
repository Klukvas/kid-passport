import { seedDoctor } from '../health/seed.js';
import { table, type RouteFixture, type World } from './world.js';

const D = '/families/:familyId/doctors';
const parents = (status: number) => table(status, status, 403, 403, 404, 404, 404, 404, 401);
const item = async ({ t, familyId }: World) => ({ itemId: await seedDoctor(t, familyId) });

export default [
  { route: `GET ${D}`, expected: parents(200) },
  { route: `POST ${D}`, expected: parents(201), arrange: () => ({ body: { name: 'Matrix' } }) },
  {
    route: `PATCH ${D}/:itemId`,
    expected: parents(200),
    arrange: async (world) => ({ params: await item(world), body: { name: 'Matrix' } }),
  },
  {
    route: `DELETE ${D}/:itemId`,
    expected: parents(204),
    arrange: async (world) => ({ params: await item(world) }),
  },
] satisfies RouteFixture[];
