import { SessionService } from '../../src/features/auth/session.service.js';
import { newEmail, requestCode } from '../helpers/auth.js';
import { createUser } from '../helpers/factories.js';
import { everyone, signedIn, type RouteFixture } from './world.js';

export default [
  {
    route: 'POST /auth/code',
    expected: everyone(202),
    arrange: () => ({ body: { email: newEmail(), locale: 'uk' } }),
  },
  {
    route: 'POST /auth/verify',
    expected: everyone(200),
    arrange: async ({ t }) => {
      const email = newEmail();
      const { challengeId, code } = await requestCode(t, email);
      return { body: { challengeId, email, code, client: 'mobile' } };
    },
  },
  {
    route: 'POST /auth/refresh',
    expected: everyone(200),
    arrange: async ({ t }) => {
      const userId = await createUser(t.prisma);
      const { refreshToken } = await t.app
        .get(SessionService)
        .create(t.prisma, userId, 'MOBILE', undefined);
      return { body: { refreshToken } };
    },
  },
  { route: 'POST /auth/logout', expected: signedIn(200) },
  { route: 'GET /auth/csrf', expected: signedIn(200) },
] satisfies RouteFixture[];
