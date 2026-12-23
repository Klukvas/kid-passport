import '../src/core/i18n';
import { type TokenPair, type User } from '@kp/shared';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { loadLock, locked, lockUnknown, unlock } from '../src/core/lock/useAppLock';
import { biometrics } from '../src/core/native/biometrics';
import { database } from '../src/core/native/database';
import { files } from '../src/core/native/files';
import { secureStore } from '../src/core/native/secureStore';
import { bootstrap, familyCache, queryClient, session } from '../src/core/services';
import { UnreadableScreen } from '../src/ui/UnreadableScreen';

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
afterAll(() => queryClient.clear());

async function signedIn() {
  await session.start(tokens, user);
  await familyCache.applyAccess([{ familyId: FAMILY, version: 1, role: 'PARENT' }]);
  await familyCache.write(FAMILY, 'data');
}

function brokenKeychain() {
  const fail = () => Promise.reject(new Error('keychain'));
  return [
    jest.spyOn(secureStore, 'get').mockImplementation(fail),
    jest.spyOn(secureStore, 'set').mockImplementation(fail),
    jest.spyOn(secureStore, 'delete').mockImplementation(fail),
  ];
}

it('does not lock someone who never turned the lock on after a passing error', async () => {
  locked.set(false);
  const read = jest.spyOn(secureStore, 'get').mockRejectedValue(new Error('keychain'));
  await loadLock();
  expect([locked.get(), lockUnknown.get()]).toEqual([false, true]);
  read.mockRestore();
  await loadLock();
  expect([locked.get(), lockUnknown.get()]).toEqual([false, false]);
});

it('opens the lock on a device that has no passcode any more', async () => {
  locked.set(true);
  jest.spyOn(biometrics, 'hasDeviceSecurity').mockResolvedValue(false);
  await unlock('Unlock', 'Cancel');
  expect(locked.get()).toBe(false);
});

it('signs out and erases the device while the keychain keeps failing', async () => {
  await signedIn();
  const clear = jest.spyOn(files, 'clearPrivate');
  const broken = brokenKeychain();
  await bootstrap().then((stop) => stop());
  await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 375, height: 800 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <UnreadableScreen />
    </SafeAreaProvider>,
  );
  await fireEvent.press(screen.getByRole('button', { name: 'Sign out and erase this device' }));
  await act(async () => {
    await fireEvent.press(screen.getByRole('button', { name: 'Erase' }));
    await new Promise((resolve) => setImmediate(resolve));
  });
  expect(session.state().status).toBe('signedOut');
  expect(await database.list()).toEqual([]);
  expect(clear).toHaveBeenCalled();
  expect(await files.eraseDue()).toBe(true);

  // The keychain works again and still holds the old session: it must not come back.
  broken.forEach((spy) => spy.mockRestore());
  await bootstrap().then((stop) => stop());
  expect(session.state().status).toBe('signedOut');
  expect(await secureStore.get('kp.session')).toBeNull();
  expect(await files.eraseDue()).toBe(false);
});
