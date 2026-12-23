import {
  meAccessSchema,
  type mobileSessionResponseSchema,
  type AccessFingerprint,
  type MeAccess,
} from '@kp/shared';
import { QueryClient } from '@tanstack/react-query';
import { type z } from 'zod';
import { createFamilyCache } from './access/familyCache';
import { persistQueries, restoreQueries } from './access/persist';
import { createApiClient } from './api/client';
import { ApiError } from './api/errors';
import { API_URL } from './config';
import { reportError } from './monitoring/sentry';
import { database } from './native/database';
import { randomHex } from './native/random';
import { secureStore } from './native/secureStore';
import { createSessionStore } from './session/store';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30 * 1000,
      // Restored data must survive until a screen asks for it.
      gcTime: WEEK_MS,
      retry: (count, error) => error instanceof ApiError && error.code === 'NETWORK' && count < 1,
    },
    // Writes are online only: there is no queue of changes.
    mutations: { retry: false, networkMode: 'always' },
  },
});

export const familyCache = createFamilyCache({
  store: secureStore,
  driver: database,
  randomKey: () => randomHex(32),
  now: () => Date.now(),
  onUnencrypted: () => reportError('CACHE_NOT_ENCRYPTED'),
  onDrop(familyId, removed) {
    const queryKey = ['family', familyId];
    // Not awaited: this runs inside the cache queue that the refetch will need.
    void queryClient.cancelQueries({ queryKey }).then(() => {
      if (removed) queryClient.removeQueries({ queryKey });
      else void queryClient.resetQueries({ queryKey });
      void queryClient.invalidateQueries({ queryKey: ['me'] });
    });
  },
});

export const session = createSessionStore(secureStore);

/** Order matters: the session goes first so that nothing in flight can write again. */
async function endSession(): Promise<void> {
  await session.clear();
  await familyCache.wipeAll();
  queryClient.clear();
}

async function onAccess(entries: AccessFingerprint[]): Promise<void> {
  const added = entries.some(({ familyId }) => !familyCache.families()[familyId]);
  await familyCache.applyAccess(entries);
  if (added) {
    // The response being handled may be that very query: let it finish.
    void queryClient.invalidateQueries({ queryKey: ['me', 'access'] }, { cancelRefetch: false });
  }
}

export const api = createApiClient({
  baseUrl: API_URL,
  fetch: (input, init) => fetch(input, init),
  session,
  onRevoked: endSession,
  onAccess,
});

export const meAccessQuery = {
  queryKey: ['me', 'access'],
  queryFn: async (): Promise<MeAccess> => {
    const access = await api.request('/me/access', { schema: meAccessSchema });
    await familyCache.setExpiry(access.families);
    return access;
  },
};

export async function signIn(
  response: z.output<typeof mobileSessionResponseSchema>,
): Promise<void> {
  // Nothing of a previous account may be visible to the next one.
  await familyCache.wipeAll();
  queryClient.clear();
  const { user, ...tokens } = response;
  await session.start(tokens, user);
}

export async function signOut(): Promise<void> {
  try {
    await api.request('/auth/logout', { method: 'POST' });
  } catch {
    // Signing out works offline too; the server session expires by itself.
  }
  await endSession();
}

/** Runs before the first screen: expired caches are erased before anything can show them. */
export async function bootstrap(): Promise<() => void> {
  await session.load();
  await familyCache.load();
  if (session.state().status !== 'signedIn') {
    await familyCache.wipeAll();
  } else {
    await familyCache.sweep();
    await restoreQueries(queryClient, familyCache);
  }
  return persistQueries(queryClient, familyCache);
}
