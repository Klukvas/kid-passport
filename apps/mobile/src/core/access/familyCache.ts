import { type AccessFingerprint } from '@kp/shared';
import { type CacheDatabase, type DatabaseDriver, type KeyValueStore } from '../native/types';
import { isCacheable, isCacheExpired, type FamilyRecord } from './expiry';

const INDEX_KEY = 'kp.families';
/** Every family that may still have a key or a file, so that a damaged index hides none. */
const KNOWN_KEY = 'kp.families.known';
/** Families whose data must be erased before anything of theirs is read or written again. */
const PENDING_KEY = 'kp.families.erase';
const keyName = (familyId: string) => `kp.dbkey.${familyId}`;
const fileName = (familyId: string) => `kp-${familyId}.db`;
const FILE_PATTERN = /^kp-(.+)\.db$/;

export type FamilyIndex = Record<string, FamilyRecord>;

export interface FamilyCacheOptions {
  store: KeyValueStore;
  driver: DatabaseDriver;
  randomKey(): Promise<string>;
  now(): number;
  /**
   * The family's in-memory data must be dropped, at once: it is called before the files go.
   * `removed`: the membership is gone.
   */
  onDrop(familyId: string, removed: boolean): void;
  onUnencrypted?(): void;
  /** Something could not be erased; it is tried again by the next sweep or wipe. */
  onEraseFailed?(): void;
}

export type FamilyCache = ReturnType<typeof createFamilyCache>;

/** One database file and one key per family, so that access can be erased family by family. */
export function createFamilyCache(options: FamilyCacheOptions) {
  const { store, driver } = options;
  let index: FamilyIndex = {};
  let known = new Set<string>();
  const erasures = new Map<string, number>();
  const pending = new Set<string>();
  /** Expired families already erased: the next contact with the server lifts the mark. */
  const swept = new Set<string>();
  let queue: Promise<unknown> = Promise.resolve();

  // Every change runs in turn: a late write must not recreate what a wipe has just removed.
  function serial<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  }

  const saveIndex = () => store.set(INDEX_KEY, JSON.stringify(index));
  const saveKnown = () => store.set(KNOWN_KEY, JSON.stringify([...known]));
  const savePending = () =>
    pending.size > 0
      ? store.set(PENDING_KEY, JSON.stringify([...pending]))
      : store.delete(PENDING_KEY);

  /** Changes when the family's role or version does, or its data is dropped. */
  function stamp(familyId: string): string {
    const record = index[familyId];
    return `${record?.version}:${record?.role}:${erasures.get(familyId) ?? 0}`;
  }

  function drop(familyId: string, removed: boolean): void {
    erasures.set(familyId, (erasures.get(familyId) ?? 0) + 1);
    options.onDrop(familyId, removed);
  }

  /** The key goes first: without it the file is unreadable even if deleting it fails. */
  async function erase(familyId: string): Promise<void> {
    const results = [
      await Promise.allSettled([store.delete(keyName(familyId))]),
      await Promise.allSettled([driver.remove(fileName(familyId))]),
    ].flat();
    if (results.some((result) => result.status === 'rejected')) {
      options.onEraseFailed?.();
      return;
    }
    pending.delete(familyId);
    if (!index[familyId]) known.delete(familyId);
  }

  /** Memory first, then the disk; a failure for one family does not spare the others. */
  async function eraseAll(familyIds: readonly string[], removed: boolean): Promise<void> {
    for (const familyId of familyIds) {
      drop(familyId, removed);
      pending.add(familyId);
    }
    // Noted down first, so that an erase cut short or refused is finished by a later start.
    await savePending().catch(() => options.onEraseFailed?.());
    for (const familyId of familyIds) await erase(familyId);
    await saveKnown().catch(() => options.onEraseFailed?.());
    await savePending().catch(() => options.onEraseFailed?.());
  }

  /** False while an earlier erase of this family still cannot be finished. */
  async function cleared(familyId: string): Promise<boolean> {
    if (!pending.has(familyId)) return true;
    await erase(familyId);
    if (pending.has(familyId)) return false;
    await savePending().catch(() => options.onEraseFailed?.());
    return true;
  }

  async function open(familyId: string): Promise<CacheDatabase | null> {
    let key = await store.get(keyName(familyId));
    if (!key) {
      // A file left without its key cannot be read, only replaced.
      await driver.remove(fileName(familyId));
      if (!known.has(familyId)) {
        known.add(familyId);
        await saveKnown();
      }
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

  const usable = (familyId: string): boolean => {
    const record = index[familyId];
    return Boolean(record) && isCacheable(record!) && !isCacheExpired(record!, options.now());
  };

  async function readList<T>(key: string, fallback: T): Promise<T> {
    const raw = await store.get(key);
    try {
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  }

  return {
    families: (): Readonly<FamilyIndex> => index,
    stamp,

    /** Reads the index and erases expired caches. Call before anything is rendered. */
    load: () =>
      serial(async () => {
        index = await readList<FamilyIndex>(INDEX_KEY, {});
        known = new Set([...(await readList<string[]>(KNOWN_KEY, [])), ...Object.keys(index)]);
        for (const familyId of await readList<string[]>(PENDING_KEY, [])) pending.add(familyId);
        for (const familyId of [...pending]) await cleared(familyId);
      }),

    /** Erases the data of relatives and nannies whose offline time is over. */
    sweep: () =>
      serial(async () => {
        const stale = Object.entries(index)
          .filter(([id, record]) => !swept.has(id) && isCacheExpired(record, options.now()))
          .map(([familyId]) => familyId);
        for (const familyId of stale) swept.add(familyId);
        if (stale.length > 0) await eraseAll(stale, false);
        // What an earlier attempt could not erase is tried again on disk only: its memory was
        // dropped then, and what is there now was fetched since.
        const orphans = [...known].filter((familyId) => !index[familyId]);
        const left = [...new Set([...orphans, ...pending])].filter((id) => !stale.includes(id));
        if (left.length === 0) return;
        for (const familyId of left) pending.add(familyId);
        await savePending().catch(() => options.onEraseFailed?.());
        for (const familyId of left) await erase(familyId);
        await saveKnown().catch(() => options.onEraseFailed?.());
        await savePending().catch(() => options.onEraseFailed?.());
      }),

    /** Applies a valid access header. Never call it for a missing one. */
    applyAccess: (entries: readonly AccessFingerprint[]) =>
      serial(async () => {
        const now = options.now();
        const next: FamilyIndex = {};
        const changed: string[] = [];
        for (const { familyId, version, role } of entries) {
          const before = index[familyId];
          // A response that was overtaken on the way says nothing new.
          if (before && version < before.version) {
            next[familyId] = before;
            continue;
          }
          const same = before && before.version === version && before.role === role;
          if (before && !same) changed.push(familyId);
          next[familyId] = {
            version,
            role,
            lastContactAt: now,
            ...(same && before.expiresAt !== undefined ? { expiresAt: before.expiresAt } : {}),
          };
          known.add(familyId);
          swept.delete(familyId);
        }
        const removed = Object.keys(index).filter((familyId) => !next[familyId]);
        index = next;
        await eraseAll(changed, false);
        await eraseAll(removed, true);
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
        if (!(await cleared(familyId)) || !usable(familyId)) return null;
        const raw = await (await open(familyId))?.read();
        if (!raw) return null;
        const { version, role } = index[familyId]!;
        try {
          // Data stored under another version or role must not be shown under this one.
          const blob = JSON.parse(raw) as { version?: unknown; role?: unknown; value?: unknown };
          const matches = blob.version === version && blob.role === role;
          return matches && typeof blob.value === 'string' ? blob.value : null;
        } catch {
          return null;
        }
      }),

    /** `takenAt`: the `stamp` at the time the value was taken from memory. */
    write: (familyId: string, value: string, takenAt?: string) =>
      serial(async () => {
        if (!(await cleared(familyId)) || !usable(familyId)) return;
        if (takenAt !== undefined && takenAt !== stamp(familyId)) return;
        const { version, role } = index[familyId]!;
        await (await open(familyId))?.write(JSON.stringify({ version, role, value }));
      }),

    wipeAll: () =>
      serial(async () => {
        const files = await driver.list().catch(() => []);
        for (const name of files) {
          const familyId = FILE_PATTERN.exec(name)?.[1];
          if (familyId) known.add(familyId);
        }
        const all = [...new Set([...Object.keys(index), ...known])];
        index = {};
        await eraseAll(all, true);
        await store.delete(INDEX_KEY);
        if (known.size === 0) await store.delete(KNOWN_KEY);
        swept.clear();
      }),
  };
}
