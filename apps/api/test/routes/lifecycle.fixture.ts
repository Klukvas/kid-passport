import { table, type RouteFixture } from './world.js';

const C = '/families/:familyId/children';
const parents = (status: number) => table(status, status, 403, 403, 404, 404, 404, 404, 401);

export default [
  { route: `GET ${C}/deleted`, expected: parents(200) },
  { route: `DELETE ${C}/:childId`, expected: parents(204) },
  {
    route: `POST ${C}/:childId/restore`,
    expected: parents(200),
    arrange: async ({ t, childId }) => {
      await t.prisma.child.update({
        where: { id: childId },
        data: { status: 'DELETION_PENDING', deletionRequestedAt: new Date() },
      });
      return {};
    },
  },
  {
    route: `POST ${C}/:childId/archive`,
    expected: parents(200),
    // Only a grown-up child can be archived.
    arrange: async ({ t, childId }) => {
      await t.prisma.child.update({
        where: { id: childId },
        data: { birthDate: new Date('2000-01-01') },
      });
      return {};
    },
  },
] satisfies RouteFixture[];
