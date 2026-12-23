import { createFamilyCache } from '../src/core/access/familyCache';
import { files } from '../src/core/native/files';
import { type DatabaseDriver, type KeyValueStore } from '../src/core/native/types';
import { bootstrap, familyCache, queryClient, session, signOut } from '../src/core/services';
import { registerSessionHook, runSessionHooks } from '../src/core/session/hooks';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});
afterAll(() => queryClient.clear());

it('wipes the device even when the note about the session cannot be written', async () => {
  globalThis.fetch = jest.fn(() => Promise.reject(new TypeError('offline')));
  await bootstrap().then((stop) => stop());
  await session.start(
    { accessToken: 'a', accessExpiresAt: '2099-01-01T00:00:00.000Z', refreshToken: 'r' },
    {
      id: A,
      email: 'a@example.com',
      locale: 'uk',
      timezone: 'Europe/Kyiv',
      reminderTime: '09:00',
      marketingOptIn: false,
    },
  );
  await familyCache.applyAccess([{ familyId: A, version: 1, role: 'PARENT' }]);
  queryClient.setQueryData(['family', A, 'children'], ['a child']);
  jest.spyOn(files, 'markErase').mockRejectedValue(new Error('disk full'));
  await signOut();
  expect(familyCache.families()).toEqual({});
  expect(queryClient.getQueryCache().getAll()).toEqual([]);
});

it('does not make a wipe wait for a sign-in that hangs, and stops the sign-in', async () => {
  const calls: string[] = [];
  const failures: string[] = [];
  let running: AbortSignal | undefined;
  const unregister = registerSessionHook('push', {
    signIn: (_userId, signal) => {
      running = signal;
      return new Promise<void>(() => {});
    },
    wipe: () => void calls.push('wiped'),
  });
  void runSessionHooks('signIn', 'user', (id) => failures.push(id));
  await new Promise((resolve) => setImmediate(resolve));
  const started = Date.now();
  await runSessionHooks('wipe', '', (id) => failures.push(id));
  expect(Date.now() - started).toBeLessThan(1000);
  expect(running?.aborted).toBe(true);
  expect(calls).toEqual(['wiped']);
  expect(failures).toEqual([]);
  unregister();
});

it('never starts a sign-in that was still waiting when the session ended', async () => {
  const signIn = jest.fn();
  const unregister = registerSessionHook('push', { signIn });
  const waiting = runSessionHooks('signIn', 'user', () => {});
  await Promise.all([waiting, runSessionHooks('signOut', '', () => {})]);
  expect(signIn).not.toHaveBeenCalled();
  unregister();
});

it('retries a failing erase every minute without dropping what was fetched since', async () => {
  const secrets = new Map<string, string>();
  const broken = { erase: false };
  const dropped: string[] = [];
  const store: KeyValueStore = {
    get: async (key) => secrets.get(key) ?? null,
    set: async (key, value) => void secrets.set(key, value),
    delete: async (key) => void secrets.delete(key),
  };
  const remove = jest.fn(async () => {
    if (broken.erase) throw new Error('busy');
  });
  const driver: DatabaseDriver = {
    open: async () => ({ read: async () => null, write: async () => {} }),
    remove,
    list: async () => [],
  };
  const cache = createFamilyCache({
    store,
    driver,
    randomKey: async () => 'f'.repeat(64),
    now: () => 1_000_000,
    onDrop: (familyId) => dropped.push(familyId),
  });
  await cache.applyAccess([{ familyId: A, version: 1, role: 'PARENT' }]);
  broken.erase = true;
  await cache.applyAccess([{ familyId: A, version: 2, role: 'RELATIVE' }]);
  expect(dropped).toEqual([A]);
  remove.mockClear();
  await cache.sweep();
  await cache.sweep();
  expect(remove).toHaveBeenCalledTimes(2);
  expect(dropped).toEqual([A]);
  broken.erase = false;
  await cache.sweep();
  remove.mockClear();
  await cache.sweep();
  expect(remove).not.toHaveBeenCalled();
});
