import { type TokenPair, type User } from '@kp/shared';
import { shouldLock } from '../src/core/lock/policy';
import { type KeyValueStore } from '../src/core/native/types';
import { createSessionStore } from '../src/core/session/store';

const pair = (n: number): TokenPair => ({
  accessToken: `access-${n}`,
  accessExpiresAt: '2030-01-01T00:00:00.000Z',
  refreshToken: `refresh-${n}`,
});
const user: User = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'a@example.com',
  locale: 'uk',
  timezone: 'Europe/Kyiv',
  reminderTime: '09:00',
  marketingOptIn: false,
};

function setup() {
  const saved = new Map<string, string>();
  const gate: { set?: Promise<void>; broken?: boolean } = {};
  const store: KeyValueStore = {
    get: async (key) => {
      if (gate.broken) throw new Error('keychain locked');
      return saved.get(key) ?? null;
    },
    set: async (key, value) => {
      await gate.set;
      saved.set(key, value);
    },
    delete: async (key) => void saved.delete(key),
  };
  const hold = () => {
    let release = () => {};
    let fail = () => {};
    gate.set = new Promise((resolve, reject) => {
      release = resolve;
      fail = () => reject(new Error('full'));
    });
    return { release, fail };
  };
  return { session: createSessionStore(store), saved, gate, hold };
}

it('uses new tokens only once they are stored', async () => {
  const { session, hold } = setup();
  await session.start(pair(1), user);
  const held = hold();
  const saving = session.saveTokens(pair(2));
  expect(session.tokens()).toEqual(pair(1));
  held.fail();
  await expect(saving).rejects.toThrow('full');
  expect(session.tokens()).toEqual(pair(1));
});

it('lets no slow write finish after the session is cleared', async () => {
  const { session, saved, hold } = setup();
  await session.start(pair(1), user);
  const held = hold();
  const saving = session.saveTokens(pair(2));
  const clearing = session.clear();
  held.release();
  await Promise.all([saving, clearing]);
  expect(saved.size).toBe(0);
  expect(session.tokens()).toBeNull();
});

it('does not take an unreadable keychain for a signed out device', async () => {
  const { session, gate } = setup();
  gate.broken = true;
  await session.load();
  expect(session.state().status).toBe('unavailable');
});

it('locks when the clock went back while the app was away', () => {
  expect(shouldLock(true, 100_000, 50_000)).toBe(true);
});
