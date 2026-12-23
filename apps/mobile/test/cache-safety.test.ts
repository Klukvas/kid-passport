import { QueryClient } from '@tanstack/react-query';
import { createFamilyCache } from '../src/core/access/familyCache';
import { familyKey, saveQueries } from '../src/core/access/persist';
import { type DatabaseDriver, type KeyValueStore } from '../src/core/native/types';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const parent = (familyId: string, version = 1) => ({ familyId, version, role: 'PARENT' }) as const;

function setup() {
  const secrets = new Map<string, string>();
  const files = new Map<string, string>();
  const gate: { delete?: Promise<void>; broken?: string } = {};
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  const dropped: string[] = [];
  const store: KeyValueStore = {
    get: async (key) => secrets.get(key) ?? null,
    set: async (key, value) => void secrets.set(key, value),
    delete: async (key) => {
      await gate.delete;
      secrets.delete(key);
    },
  };
  const driver: DatabaseDriver = {
    open: async (name) => ({
      read: async () => files.get(name) ?? null,
      write: async (value) => void files.set(name, value),
    }),
    remove: async (name) => {
      if (name === gate.broken) throw new Error('busy');
      files.delete(name);
    },
    list: async () => [...files.keys()],
  };
  const create = () =>
    createFamilyCache({
      store,
      driver,
      randomKey: async () => 'f'.repeat(64),
      now: () => 1_000_000,
      onDrop: (familyId) => {
        dropped.push(familyId);
        client.removeQueries({ queryKey: ['family', familyId] });
      },
    });
  return { cache: create(), create, secrets, files, gate, client, dropped };
}

it('never writes the data of an old role under the new one', async () => {
  const { cache, files, gate, client } = setup();
  await cache.applyAccess([parent(A)]);
  client.setQueryData(familyKey(A, 'children'), ['parent only']);
  let release = () => {};
  gate.delete = new Promise((resolve) => (release = resolve));
  const change = cache.applyAccess([{ familyId: A, version: 2, role: 'RELATIVE' }]);
  // The save timer fires while the key is being deleted.
  await new Promise((resolve) => setImmediate(resolve));
  const save = saveQueries(client, cache);
  release();
  await Promise.all([change, save]);
  expect(files.get(`kp-${A}.db`) ?? '').not.toContain('parent only');
});

it.each(['applyAccess', 'wipeAll'] as const)(
  'erases the other families and the memory when %s fails for one',
  async (how) => {
    const { cache, files, secrets, gate, dropped } = setup();
    await cache.applyAccess([parent(A), parent(B)]);
    await cache.write(A, 'a');
    await cache.write(B, 'b');
    gate.broken = `kp-${A}.db`;
    await (how === 'wipeAll' ? cache.wipeAll() : cache.applyAccess([]));
    expect(dropped).toEqual([A, B]);
    expect([...files.keys()]).toEqual([`kp-${A}.db`]);
    expect([...secrets.keys()].filter((key) => key.startsWith('kp.dbkey.'))).toEqual([]);
    // The next attempt finishes the job.
    gate.broken = '';
    await cache.sweep();
    expect(files.size).toBe(0);
  },
);

it('stores nothing for a nanny until the end of her access is known', async () => {
  const { cache, files } = setup();
  await cache.applyAccess([{ familyId: A, version: 1, role: 'NANNY' }]);
  await cache.write(A, 'data');
  expect(files.size).toBe(0);
  await cache.setExpiry([{ familyId: A, expiresAt: null }]);
  await cache.write(A, 'data');
  expect(files.size).toBe(1);
});

it('ignores an access entry that is older than the known one', async () => {
  const { cache, files } = setup();
  await cache.applyAccess([parent(A, 3)]);
  await cache.write(A, 'data');
  await cache.applyAccess([{ familyId: A, version: 2, role: 'RELATIVE' }]);
  expect(cache.families()[A]).toMatchObject({ version: 3, role: 'PARENT' });
  expect(files.get(`kp-${A}.db`)).toContain('data');
});

it('wipes files and keys that a damaged index no longer names', async () => {
  const { cache, create, files, secrets } = setup();
  await cache.applyAccess([parent(A)]);
  await cache.write(A, 'data');
  secrets.set('kp.families', 'not json');
  const next = create();
  await next.load();
  await next.wipeAll();
  expect(files.size).toBe(0);
  expect([...secrets.keys()]).toEqual([]);
});
