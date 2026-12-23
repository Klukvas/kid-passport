import { createFamilyCache } from '../src/core/access/familyCache';
import { type DatabaseDriver, type KeyValueStore } from '../src/core/native/types';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const parent = { familyId: A, version: 1, role: 'PARENT' } as const;
const relative = { familyId: A, version: 2, role: 'RELATIVE' } as const;

function setup() {
  const secrets = new Map<string, string>();
  const files = new Map<string, string>();
  const broken = { erase: false };
  const store: KeyValueStore = {
    get: async (key) => secrets.get(key) ?? null,
    set: async (key, value) => void secrets.set(key, value),
    delete: async (key) => {
      if (broken.erase && key.startsWith('kp.dbkey.')) throw new Error('busy');
      secrets.delete(key);
    },
  };
  const driver: DatabaseDriver = {
    open: async (name) => ({
      read: async () => files.get(name) ?? null,
      write: async (value) => void files.set(name, value),
    }),
    remove: async (name) => {
      if (broken.erase) throw new Error('busy');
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
      onDrop: () => {},
    });
  return { cache: create(), create, secrets, files, broken };
}

async function filled() {
  const context = setup();
  await context.cache.applyAccess([parent]);
  await context.cache.write(A, 'parent only');
  return context;
}

it('finishes at the next start an erase that failed after a role change', async () => {
  const { cache, create, files, broken } = await filled();
  broken.erase = true;
  await cache.applyAccess([relative]);
  expect(await cache.read(A)).toBeNull();
  broken.erase = false;
  const next = create();
  await next.load();
  expect(files.size).toBe(0);
  expect(await next.read(A)).toBeNull();
});

it('reads and writes nothing while the erase keeps failing', async () => {
  const { cache, create, files, broken } = await filled();
  broken.erase = true;
  await cache.applyAccess([relative]);
  const next = create();
  await next.load();
  expect(await next.read(A)).toBeNull();
  await next.write(A, 'new');
  expect([...files.values()].join()).not.toContain('new');
  broken.erase = false;
  await next.write(A, 'new');
  expect(await next.read(A)).toBe('new');
});

it('does not return data stored under another version or role', async () => {
  const { create, secrets } = await filled();
  // The index moved on and the erase never happened, not even as a note.
  secrets.set('kp.families', JSON.stringify({ [A]: { ...relative, lastContactAt: 1_000_000 } }));
  const next = create();
  await next.load();
  expect(await next.read(A)).toBeNull();
});
