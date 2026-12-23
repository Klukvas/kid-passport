import { type TokenPair, type User } from '@kp/shared';
import { files } from '../src/core/native/files';
import { secureStore } from '../src/core/native/secureStore';
import { bootstrap, familyCache, queryClient, session, signOut } from '../src/core/services';
import { registerSessionHook } from '../src/core/session/hooks';

const FAMILY = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const tokens: TokenPair = {
  accessToken: 'access',
  accessExpiresAt: '2030-01-01T00:00:00.000Z',
  refreshToken: 'refresh',
};
const user: User = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'a@example.com',
  locale: 'uk',
  timezone: 'Europe/Kyiv',
  reminderTime: '09:00',
  marketingOptIn: false,
};

afterEach(() => jest.restoreAllMocks());
// Cached queries hold week-long garbage collection timers.
afterAll(() => queryClient.clear());

async function signedIn() {
  await session.start(tokens, user);
  await familyCache.applyAccess([{ familyId: FAMILY, version: 1, role: 'PARENT' }]);
  queryClient.setQueryData(['family', FAMILY, 'children'], ['child']);
}

it('signs out on the device without waiting for the server', async () => {
  await signedIn();
  let answer: (value: Response) => void = () => {};
  const fetch = jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(() => new Promise<Response>((resolve) => (answer = resolve)));
  await signOut();
  expect(session.state().status).toBe('signedOut');
  expect(familyCache.families()).toEqual({});
  // The server is still told, with the tokens the device no longer keeps.
  expect(fetch.mock.calls[0]?.[0]).toContain('/v1/auth/logout');
  answer(new Response('{}'));
});

it('wipes even when a hook of a feature fails', async () => {
  await signedIn();
  jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
  const calls: string[] = [];
  const unregister = [
    registerSessionHook('broken', {
      wipe: () => {
        throw new Error('no');
      },
      signOut: async () => Promise.reject(new Error('no')),
    }),
    registerSessionHook('working', {
      wipe: () => void calls.push('wipe'),
      signOut: () => void calls.push('signOut'),
    }),
  ];
  const clearFiles = jest.spyOn(files, 'clearPrivate');
  await signOut();
  unregister.forEach((remove) => remove());
  expect(calls).toEqual(['wipe', 'signOut']);
  expect(clearFiles).toHaveBeenCalled();
  expect(familyCache.families()).toEqual({});
});

it('erases nothing at start when the keychain cannot be read', async () => {
  await signedIn();
  jest.spyOn(secureStore, 'get').mockRejectedValue(new Error('keychain locked'));
  const erased = jest.spyOn(secureStore, 'delete');
  (await bootstrap())();
  expect(session.state().status).toBe('unavailable');
  expect(erased).not.toHaveBeenCalled();
});

it('clears the private files whenever a family is dropped', async () => {
  await signedIn();
  const clearFiles = jest.spyOn(files, 'clearPrivate');
  await familyCache.applyAccess([{ familyId: FAMILY, version: 2, role: 'RELATIVE' }]);
  expect(clearFiles).toHaveBeenCalledTimes(1);
  // The seven day rule, and only once: a later sweep must not take a fresh pick away.
  jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 8 * 24 * 60 * 60 * 1000);
  await familyCache.sweep();
  await familyCache.sweep();
  expect(clearFiles).toHaveBeenCalledTimes(2);
  jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
  await signOut();
});
