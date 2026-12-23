import { grantHealth, seedAllergy, seedCondition, seedMedication } from '../health/seed.js';
import { table, type RouteFixture, type World } from './world.js';

const C = '/families/:familyId/children/:childId';
const parents = (status: number) => table(status, status, 403, 403, 404, 404, 404, 404, 401);

async function consented({ t, familyId, self }: World) {
  if (self) await grantHealth(t, familyId, self.userId).catch(() => undefined);
}

export default [
  { route: `GET ${C}/allergies`, expected: table(200, 200, 200, 200, 404, 404, 404, 404, 401) },
  {
    route: `POST ${C}/allergies`,
    expected: parents(201),
    arrange: async (world) => {
      await consented(world);
      return { body: { allergen: 'Matrix' } };
    },
  },
  {
    route: `PATCH ${C}/allergies/:itemId`,
    expected: parents(200),
    arrange: async (world) => {
      await consented(world);
      const { t, familyId, childId, owner } = world;
      const itemId = await seedAllergy(t, { familyId, childId }, owner.userId);
      return { params: { itemId }, body: { allergen: 'Matrix' } };
    },
  },
  {
    route: `DELETE ${C}/allergies/:itemId`,
    expected: parents(204),
    arrange: async ({ t, familyId, childId, owner }) => {
      const itemId = await seedAllergy(t, { familyId, childId }, owner.userId);
      return { params: { itemId } };
    },
  },
  { route: `GET ${C}/medications`, expected: parents(200) },
  {
    route: `POST ${C}/medications`,
    expected: parents(201),
    arrange: async (world) => {
      await consented(world);
      return { body: { name: 'Matrix' } };
    },
  },
  {
    route: `PATCH ${C}/medications/:itemId`,
    expected: parents(200),
    arrange: async (world) => {
      await consented(world);
      const { t, familyId, childId, owner } = world;
      const itemId = await seedMedication(t, { familyId, childId }, owner.userId);
      return { params: { itemId }, body: { name: 'Matrix' } };
    },
  },
  {
    route: `DELETE ${C}/medications/:itemId`,
    expected: parents(204),
    arrange: async ({ t, familyId, childId, owner }) => {
      const itemId = await seedMedication(t, { familyId, childId }, owner.userId);
      return { params: { itemId } };
    },
  },
  { route: `GET ${C}/conditions`, expected: parents(200) },
  {
    route: `POST ${C}/conditions`,
    expected: parents(201),
    arrange: async (world) => {
      await consented(world);
      return { body: { text: 'Matrix' } };
    },
  },
  {
    route: `PATCH ${C}/conditions/:itemId`,
    expected: parents(200),
    arrange: async (world) => {
      await consented(world);
      const { t, familyId, childId, owner } = world;
      const itemId = await seedCondition(t, { familyId, childId }, owner.userId);
      return { params: { itemId }, body: { text: 'Matrix' } };
    },
  },
  {
    route: `DELETE ${C}/conditions/:itemId`,
    expected: parents(204),
    arrange: async ({ t, familyId, childId, owner }) => {
      const itemId = await seedCondition(t, { familyId, childId }, owner.userId);
      return { params: { itemId } };
    },
  },
] satisfies RouteFixture[];
