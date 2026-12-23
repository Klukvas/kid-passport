import { randomUUID } from 'node:crypto';
import { table, type RouteFixture } from './world.js';

const grant = { kind: 'HEALTH_DATA', textVersion: 'draft-1', locale: 'uk' };

export default [
  {
    route: 'GET /families/:familyId/consents',
    expected: table(200, 200, 403, 403, 404, 404, 404, 404, 401),
  },
  {
    route: 'POST /families/:familyId/consents',
    expected: table(201, 201, 403, 403, 404, 404, 404, 404, 401),
    arrange: () => ({ body: grant }),
  },
  {
    route: 'POST /families/:familyId/consents/:kind/withdraw',
    expected: table(200, 200, 403, 403, 404, 404, 404, 404, 401),
    arrange: async ({ t, actor, familyId, owner, self }) => {
      const userId = actor === 'parent' ? self!.userId : owner.userId;
      await t.prisma.consent.create({
        data: {
          id: randomUUID(),
          familyId,
          userId,
          kind: 'HEALTH_DATA',
          textVersion: 'draft-1',
          locale: 'uk',
        },
      });
      return { params: { kind: 'HEALTH_DATA' }, body: { confirm: true } };
    },
  },
] satisfies RouteFixture[];
