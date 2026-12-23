import { grantHealth } from '../health/seed.js';
import { seedRecord } from '../vaccinations/seed.js';
import { signedIn, table, type RouteFixture, type World } from './world.js';

const V = '/families/:familyId/children/:childId/vaccinations';
const parents = (status: number) => table(status, status, 403, 403, 404, 404, 404, 404, 401);

async function consented({ t, familyId, childId, self }: World) {
  await t.prisma.child.update({ where: { id: childId }, data: { calendarCountry: 'UA' } });
  if (self) await grantHealth(t, familyId, self.userId).catch(() => undefined);
}
const record = async ({ t, familyId, childId, owner }: World) => ({
  itemId: await seedRecord(t, { familyId, childId }, owner.userId),
});

export default [
  { route: 'GET /calendars', expected: signedIn(200) },
  { route: `GET ${V}`, expected: parents(200) },
  {
    route: `PUT ${V}/calendar`,
    expected: parents(200),
    arrange: () => ({ body: { country: 'PL', variant: '5w1' } }),
  },
  {
    route: `POST ${V}/records`,
    expected: parents(201),
    arrange: async (world) => {
      await consented(world);
      return { body: { doseKey: 'UA-MMR-1' } };
    },
  },
  {
    route: `POST ${V}/records/bulk`,
    expected: parents(201),
    arrange: async (world) => {
      await consented(world);
      return { body: { doseKeys: ['UA-MMR-1', 'UA-CHK-2M'] } };
    },
  },
  {
    route: `PATCH ${V}/records/:itemId`,
    expected: parents(200),
    arrange: async (world) => {
      await consented(world);
      return { params: await record(world), body: { note: 'Matrix' } };
    },
  },
  {
    route: `DELETE ${V}/records/:itemId`,
    expected: parents(204),
    arrange: async (world) => ({ params: await record(world) }),
  },
] satisfies RouteFixture[];
