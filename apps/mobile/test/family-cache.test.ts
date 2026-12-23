import { QueryClient } from '@tanstack/react-query';
import { OFFLINE_TTL_MS } from '../src/core/access/expiry';
import { createFamilyCache } from '../src/core/access/familyCache';
import { familyKey, restoreQueries, saveQueries } from '../src/core/access/persist';
import { type DatabaseDriver, type KeyValueStore } from '../src/core/native/types';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const START = Date.parse('2026-12-23T10:00:00Z');

function setup({ encrypted = true } = {}) {
  const secrets = new Map<string, string>();
  const files = new Map<string, string>();
  const log: string[] = [];
  const clock = { now: START };
  const dropped: [string, boolean][] = [];

  const store: KeyValueStore = {
    get: async (key) => secrets.get(key) ?? null,
    set: async (key, value) => void secrets.set(key, value),
    delete: async (key) => {
      if (key.startsWith('kp.dbkey.')) log.push(`key ${key}`);
      secrets.delete(key);
    },
  };
  const driver: DatabaseDriver = {
    open: async (name) =>
      encrypted
        ? {
            read: async () => files.get(name) ?? null,
            write: async (value) => void files.set(name, value),
          }
        : null,
    remove: async (name) => {
      log.push(`file ${name}`);
      files.delete(name);
    },
    list: async () => [...files.keys()],
  };
  let keys = 0;
  const create = () =>
    createFamilyCache({
      store,
      driver,
      randomKey: async () => String((keys += 1)).padStart(64, '0'),
      now: () => clock.now,
      onDrop: (familyId, removed) => dropped.push([familyId, removed]),
    });
  return { cache: create(), create, secrets, files, log, clock, dropped };
}

const parentA = { familyId: A, version: 1, role: 'PARENT' } as const;
const nannyB = { familyId: B, version: 1, role: 'NANNY' } as const;

async function filled() {
  const context = setup();
  await context.cache.applyAccess([parentA, nannyB]);
  // Without a known end a nanny's data is not stored; this one has none.
  await context.cache.setExpiry([{ familyId: B, expiresAt: null }]);
  await context.cache.write(A, 'data-a');
  await context.cache.write(B, 'data-b');
  context.log.length = 0;
  return context;
}

it('gives each family its own file and key', async () => {
  const { secrets, files } = await filled();
  expect([...files.keys()]).toEqual([`kp-${A}.db`, `kp-${B}.db`]);
  expect(secrets.get(`kp.dbkey.${A}`)).not.toBe(secrets.get(`kp.dbkey.${B}`));
});

it('erases a family that left the access header, key first', async () => {
  const { cache, log, files, dropped } = await filled();
  await cache.applyAccess([parentA]);
  expect(log).toEqual([`key kp.dbkey.${B}`, `file kp-${B}.db`]);
  expect([...files.keys()]).toEqual([`kp-${A}.db`]);
  expect(dropped).toEqual([[B, true]]);
});

it('erases everything when the header says there is no membership', async () => {
  const { cache, files } = await filled();
  await cache.applyAccess([]);
  expect(files.size).toBe(0);
});

it.each([
  ['version', { ...parentA, version: 2 }],
  ['role', { ...parentA, role: 'RELATIVE' as const }],
])('clears a family whose %s changed', async (_name, changed) => {
  const { cache, files, dropped } = await filled();
  await cache.applyAccess([changed, nannyB]);
  expect(files.has(`kp-${A}.db`)).toBe(false);
  expect(files.get(`kp-${B}.db`)).toContain('data-b');
  expect(dropped).toEqual([[A, false]]);
});

it('keeps an unchanged family', async () => {
  const { cache, log, dropped } = await filled();
  await cache.applyAccess([parentA, nannyB]);
  expect(log).toEqual([]);
  expect(dropped).toEqual([]);
});

it.each([
  ['after 7 days without the server', OFFLINE_TTL_MS + 1],
  ['when the clock went back', -5 * 60 * 1000],
])('erases the cache of a nanny %s, never of a parent', async (_name, shift) => {
  const { cache, create, clock, files } = await filled();
  clock.now = START + shift;
  expect(await cache.read(B)).toBeNull();
  // The next start of the app.
  const next = create();
  await next.load();
  await next.sweep();
  expect([...files.keys()]).toEqual([`kp-${A}.db`]);
  expect(await next.read(A)).toBe('data-a');
});

it('keeps the cache of a nanny within the limits', async () => {
  const { cache, clock } = await filled();
  clock.now = START + OFFLINE_TTL_MS - 1000;
  await cache.sweep();
  expect(await cache.read(B)).toBe('data-b');
});

it('erases the cache of a nanny whose access has ended, after a restart too', async () => {
  const { cache, create, clock, files } = await filled();
  await cache.setExpiry([{ familyId: B, expiresAt: '2026-12-23T12:00:00.000Z' }]);
  clock.now = Date.parse('2026-12-23T12:00:00Z');
  const next = create();
  await next.load();
  await next.sweep();
  expect(files.has(`kp-${B}.db`)).toBe(false);
});

it('does not let a late write recreate an erased family', async () => {
  const { cache, files } = await filled();
  await Promise.all([cache.applyAccess([parentA]), cache.write(B, 'late')]);
  expect(files.has(`kp-${B}.db`)).toBe(false);
});

it('writes nothing when the database cannot be encrypted', async () => {
  const { cache, files, secrets } = setup({ encrypted: false });
  await cache.applyAccess([parentA]);
  await cache.write(A, 'data');
  expect(files.size).toBe(0);
  expect(secrets.has(`kp.dbkey.${A}`)).toBe(false);
});

it('persists only the allowed queries of each family', async () => {
  const { cache, files } = setup();
  await cache.applyAccess([parentA]);
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  client.setQueryData(familyKey(A, 'children'), ['child']);
  client.setQueryData(familyKey(A, 'documents'), ['secret document']);
  client.setQueryData(familyKey(B, 'children'), ['other family']);
  client.setQueryData(['me'], { token: 'no' });
  await saveQueries(client, cache);
  const saved = files.get(`kp-${A}.db`) ?? '';
  expect(saved).toContain('child');
  expect(saved).not.toMatch(/secret document|other family|token/);

  const restored = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  await restoreQueries(restored, cache);
  expect(restored.getQueryData(familyKey(A, 'children'))).toEqual(['child']);
});
