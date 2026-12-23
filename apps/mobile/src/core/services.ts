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
import { locked, lockUnknown, setLockEnabled } from './lock/useAppLock';
import { database } from './native/database';
import { files } from './native/files';
import { randomHex } from './native/random';
import { secureStore } from './native/secureStore';
import { runSessionHooks, type SessionHook } from './session/hooks';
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
  onEraseFailed: () => reportError('CACHE_ERASE_FAILED'),
  onDrop(familyId, removed) {
    const queryKey = ['family', familyId];
    // Memory goes at once. Nothing is awaited: a refetch needs the cache queue we are in.
    void queryClient.cancelQueries({ queryKey });
    if (removed) queryClient.removeQueries({ queryKey });
    else void queryClient.resetQueries({ queryKey });
    void queryClient.invalidateQueries({ queryKey: ['me'] });
    // Downloads are not filed by family, so all of them go.
    void files.clearPrivate().catch(() => reportError('WIPE_FAILED'));
  },
});

export const session = createSessionStore(secureStore);

const hooks = (event: keyof SessionHook, userId = '') =>
  runSessionHooks(event, userId, () => reportError('SESSION_HOOK_FAILED'));

/** Everything of the account that is on this device. */
async function wipeDevice(): Promise<void> {
  queryClient.clear();
  const results = await Promise.allSettled([
    familyCache.wipeAll(),
    files.clearPrivate(),
    hooks('wipe'),
  ]);
  if (results.some((result) => result.status === 'rejected')) reportError('WIPE_FAILED');
}

/** Order matters: the session goes first so that nothing in flight can write again. */
async function endSession(): Promise<void> {
  // A later sign-in must not start behind the lock of the session that ended.
  locked.set(false);
  lockUnknown.set(false);
  const cleared = await session.clear().then(
    () => true,
    () => false,
  );
  if (!cleared) reportError('SESSION_CLEAR_FAILED');
  // A session still in the keychain is noted down for the next start to finish the job. A note
  // that cannot be written must not keep the data on the device now.
  await files.markErase(!cleared).catch(() => reportError('ERASE_MARK_FAILED'));
  await wipeDevice();
  await hooks('signOut');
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
  await wipeDevice();
  const { user, ...tokens } = response;
  await session.start(tokens, user);
  await files.markErase(false);
  locked.set(false);
  lockUnknown.set(false);
  // Not awaited: signing in must not wait for push or purchase services.
  void hooks('signIn', user.id);
}

export async function signOut(): Promise<void> {
  const tokens = session.tokens();
  await endSession();
  // Signing out does not wait for the server; without a network the session expires there.
  if (tokens) void api.revokeSession(tokens).catch(() => undefined);
}

/** The way out when the keychain stays unreadable. Keys go as far as the keychain allows. */
export async function eraseDevice(): Promise<void> {
  await endSession().catch(() => reportError('WIPE_FAILED'));
  await setLockEnabled(false).catch(() => undefined);
}

let stopPersisting: (() => void) | undefined;

/** Runs before the first screen: expired caches are erased before anything can show them. */
export async function bootstrap(): Promise<() => void> {
  const due = await files.eraseDue().catch(() => false);
  if (!due) await session.load();
  await familyCache.load().catch(() => reportError('CACHE_INDEX_UNREADABLE'));
  // A sign out that the keychain refused: the old session is never read again.
  if (due) await endSession();
  const { status } = session.state();
  if (status === 'signedOut') {
    await wipeDevice();
  } else if (status === 'signedIn') {
    await familyCache.sweep();
    await restoreQueries(queryClient, familyCache);
    void hooks('signIn', session.state().user?.id);
  }
  // With an unreadable keychain nothing is shown and nothing is erased.
  stopPersisting?.();
  stopPersisting = persistQueries(queryClient, familyCache);
  return stopPersisting;
}
