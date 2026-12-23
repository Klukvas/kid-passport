import { randomUUID } from 'node:crypto';
import { signedIn, table, type RouteFixture } from './world.js';

export default [
  { route: 'GET /me/notices', expected: signedIn(200) },
  {
    // A notice of the owner.
    route: 'POST /me/notices/:noticeId/read',
    expected: table(200, 404, 404, 404, 404, 404, 404, 200, 401),
    arrange: async ({ t, owner, familyId }) => {
      const id = randomUUID();
      await t.prisma.notice.create({
        data: { id, userId: owner.userId, familyId, kind: 'test', dedupeKey: id },
      });
      return { params: { noticeId: id } };
    },
  },
] satisfies RouteFixture[];
