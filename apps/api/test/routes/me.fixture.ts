import { createSession } from '../helpers/factories.js';
import { signedIn, table, type RouteFixture } from './world.js';

export default [
  { route: 'GET /me', expected: signedIn(200) },
  { route: 'PATCH /me', expected: signedIn(200), arrange: () => ({ body: { locale: 'pl' } }) },
  { route: 'GET /me/sessions', expected: signedIn(200) },
  { route: 'DELETE /me/sessions', expected: signedIn(200) },
  {
    // Another session of the owner: nobody else can see or end it.
    route: 'DELETE /me/sessions/:sessionId',
    expected: table(200, 404, 404, 404, 404, 404, 404, 200, 401),
    arrange: async ({ t, owner }) => {
      const { id } = await createSession(t.prisma, owner.userId);
      return { params: { sessionId: id } };
    },
  },
  { route: 'GET /me/access', expected: signedIn(200) },
  { route: 'GET /me/entitlements', expected: signedIn(200) },
  {
    route: 'PUT /me/devices/current',
    expected: signedIn(200),
    arrange: () => ({ body: { platform: 'ios' } }),
  },
] satisfies RouteFixture[];
