import { type AccessFingerprint } from '@kp/shared';
import { type CacheDatabase, type DatabaseDriver, type KeyValueStore } from '../native/types';
import { isCacheExpired, type FamilyRecord } from './expiry';

const INDEX_KEY = 'kp.families';
const keyName = (familyId: string) => `kp.dbkey.${familyId}`;
const fileName = (familyId: string) => `kp-${familyId}.db`;

export type FamilyIndex = Record<string, FamilyRecord>;

export interface FamilyCacheOptions {
  store: KeyValueStore;
  driver: DatabaseDriver;
  randomKey(): Promise<string>;
  now(): number;
  /** The family's in-memory data must be dropped. `removed`: the membership is gone. */
  onDrop(familyId: string, removed: boolean): void;
  onUnencrypted?(): void;
}

export type FamilyCache = ReturnType<typeof createFamilyCache>;

/** One database file and one key per family, so that access can be erased family by family. */
export function createFamilyCache(options: FamilyCacheOptions) {
  const { store, driver } = options;
  let index: FamilyIndex = {};
  let queue: Promise<unknown> = Promise.resolve();

  // Every change runs in turn: a late write must not recreate what a wipe has just removed.
  function serial<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  }

  const saveIndex = () => store.set(INDEX_KEY, JSON.stringify(index));

  /** The key goes first: without it the file is unreadable even if deleting it fails. */
  async function erase(familyId: string): Promise<void> {
    await store.delete(keyName(familyId));
    await driver.remove(fileName(familyId));
  }

  async function open(familyId: string): Promise<CacheDatabase | null> {
    let key = await store.get(keyName(familyId));
    if (!key) {
      // A file left without its key cannot be read, only replaced.
      await driver.remove(fileName(familyId));
      key = await options.randomKey();
      await store.set(keyName(familyId), key);
    }
    const db = await driver.open(fileName(familyId), key);
    if (!db) {
      await store.delete(keyName(familyId));
      options.onUnencrypted?.();
    }
    return db;
  }

  return {
    families: (): Readonly<FamilyIndex> => index,

    /** Reads the index and erases expired caches. Call before anything is rendered. */
    load: () =>
      serial(async () => {
        const raw = await store.get(INDEX_KEY);
        try {
          index = raw ? (JSON.parse(raw) as FamilyIndex) : {};
        } catch {
          index = {};
        }
      }).then(() => undefined),

    /** Erases the data of relatives and nannies whose offline time is over. */
    sweep: () =>
      serial(async () => {
        for (const [familyId, record] of Object.entries(index)) {
          if (!isCacheExpired(record, options.now())) continue;
          await erase(familyId);
          options.onDrop(familyId, false);
        }
      }),

    /** Applies a valid access header. Never call it for a missing one. */
    applyAccess: (entries: readonly AccessFingerprint[]) =>
      serial(async () => {
        const now = options.now();
        const next: FamilyIndex = {};
        for (const { familyId, version, role } of entries) {
          const known = index[familyId];
          const changed = known && (known.version !== version || known.role !== role);
          if (changed) {
            await erase(familyId);
            options.onDrop(familyId, false);
          }
          next[familyId] = {
            version,
            role,
            lastContactAt: now,
            expiresAt: known?.expiresAt ?? null,
          };
        }
        for (const familyId of Object.keys(index)) {
          if (next[familyId]) continue;
          await erase(familyId);
          options.onDrop(familyId, true);
        }
        index = next;
        await saveIndex();
      }),

    /** `/me/access` is the only source of the nanny's end date. */
    setExpiry: (items: readonly { familyId: string; expiresAt: string | null }[]) =>
      serial(async () => {
        for (const { familyId, expiresAt } of items) {
          const record = index[familyId];
          if (record) record.expiresAt = expiresAt ? Date.parse(expiresAt) : null;
        }
        await saveIndex();
      }),

    read: (familyId: string) =>
      serial(async () => {
        const record = index[familyId];
        if (!record || isCacheExpired(record, options.now())) return null;
        return (await open(familyId))?.read() ?? null;
      }),

    write: (familyId: string, value: string) =>
      serial(async () => {
        const record = index[familyId];
        if (!record || isCacheExpired(record, options.now())) return;
        await (await open(familyId))?.write(value);
      }),

    wipeAll: () =>
      serial(async () => {
        for (const familyId of Object.keys(index)) {
          await erase(familyId);
          options.onDrop(familyId, true);
        }
        index = {};
        await store.delete(INDEX_KEY);
      }),
  };
}
