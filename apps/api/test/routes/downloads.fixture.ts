import { randomUUID } from 'node:crypto';
import { hashToken, newToken } from '../../src/core/auth/tokens.js';
import { seedDocument } from '../documents/support.js';
import { later } from '../helpers/factories.js';
import { table, type RouteFixture, type World } from './world.js';

const D = '/families/:familyId/children/:childId/documents';

const item = async ({ t, familyId, childId, owner }: World) =>
  seedDocument(t, { familyId, childId }, owner.userId);

export default [
  {
    route: `POST ${D}/:itemId/download-token`,
    expected: table(200, 200, 403, 403, 404, 404, 404, 404, 401),
    arrange: async (world) => ({ params: { itemId: (await item(world)).id } }),
  },
  {
    // Public: the answer follows the person the token was issued to, not the one who asks.
    route: 'GET /downloads/:token',
    expected: table(200, 200, 404, 404, 404, 404, 404, 404, 200),
    arrange: async (world) => {
      const { fileId } = await item(world);
      const issuedTo = world.self ?? world.owner;
      const token = newToken();
      await world.t.prisma.downloadToken.create({
        data: {
          id: randomUUID(),
          tokenHash: hashToken(token),
          fileId,
          userId: issuedTo.userId,
          sessionId: issuedTo.sessionId,
          expiresAt: later(60_000),
        },
      });
      return { params: { token } };
    },
  },
] satisfies RouteFixture[];
