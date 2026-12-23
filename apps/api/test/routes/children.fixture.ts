import { grantHealth, JPEG, multipart, seedPhoto } from '../health/seed.js';
import { table, type RouteFixture, type World } from './world.js';

const C = '/families/:familyId/children';
const readers = table(200, 200, 200, 200, 404, 404, 404, 404, 401);
const parents = (status: number) => table(status, status, 403, 403, 404, 404, 404, 404, 401);

const consented = async ({ t, familyId, self }: World) => {
  if (self) await grantHealth(t, familyId, self.userId).catch(() => undefined);
};
const withPhoto = async ({ t, familyId, childId }: World) => {
  await seedPhoto(t, { familyId, childId });
};

export default [
  { route: `GET ${C}`, expected: readers },
  { route: `GET ${C}/:childId`, expected: readers },
  {
    route: `POST ${C}`,
    paid: true,
    expected: parents(201),
    arrange: () => ({ body: { firstName: 'Matrix', birthDate: '2022-05-01' } }),
  },
  {
    route: `PATCH ${C}/:childId`,
    expected: parents(200),
    arrange: () => ({ body: { firstName: 'Matrix' } }),
  },
  {
    route: `PUT ${C}/:childId/blood-group`,
    expected: parents(200),
    arrange: async (world) => {
      await consented(world);
      return { body: { bloodGroup: 'A+' } };
    },
  },
  {
    route: `PUT ${C}/:childId/notes`,
    expected: parents(200),
    arrange: async (world) => {
      await consented(world);
      return { body: { notes: 'Matrix' } };
    },
  },
  {
    route: `GET ${C}/:childId/photo`,
    expected: readers,
    arrange: async (world) => {
      await withPhoto(world);
      return {};
    },
  },
  {
    route: `PUT ${C}/:childId/photo`,
    expected: parents(200),
    arrange: () => {
      const { type, body } = multipart(JPEG);
      return { headers: { 'Content-Type': type }, body };
    },
  },
  {
    route: `DELETE ${C}/:childId/photo`,
    expected: parents(204),
    arrange: async (world) => {
      await withPhoto(world);
      return {};
    },
  },
] satisfies RouteFixture[];
