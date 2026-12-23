import { Directory } from 'expo-file-system';
import * as SQLite from 'expo-sqlite';
import { type DatabaseDriver } from './types';

const connections = new Map<string, SQLite.SQLiteDatabase>();

async function close(name: string): Promise<void> {
  const db = connections.get(name);
  connections.delete(name);
  // A damaged connection may refuse to close; it is forgotten either way.
  await db?.closeAsync().catch(() => undefined);
}

async function remove(name: string): Promise<void> {
  await close(name);
  try {
    await SQLite.deleteDatabaseAsync(name);
  } catch (error) {
    if ((await list()).includes(name)) throw error;
  }
}

async function list(): Promise<string[]> {
  const directory = new Directory(SQLite.defaultDatabaseDirectory);
  return directory.exists ? directory.list().map((entry) => entry.name) : [];
}

async function connect(name: string, keyHex: string): Promise<SQLite.SQLiteDatabase | null> {
  const open = connections.get(name);
  if (open) return open;
  if (!/^[0-9a-f]{64}$/.test(keyHex)) return null;
  const db = await SQLite.openDatabaseAsync(name, { useNewConnection: true });
  try {
    await db.execAsync(`PRAGMA key = "x'${keyHex}'"`);
    // Without SQLCipher `PRAGMA key` is silently ignored and the file would be plain text.
    const cipher = await db.getFirstAsync<{ cipher_version?: string }>('PRAGMA cipher_version');
    if (!cipher?.cipher_version) {
      await db.closeAsync();
      await remove(name);
      return null;
    }
    await db.execAsync('CREATE TABLE IF NOT EXISTS cache (id INTEGER PRIMARY KEY, value TEXT)');
  } catch (error) {
    await db.closeAsync().catch(() => undefined);
    throw error;
  }
  connections.set(name, db);
  return db;
}

export const database: DatabaseDriver = {
  async open(name, keyHex) {
    if (!(await connect(name, keyHex))) return null;
    /** A connection that went bad is opened again, once. */
    async function run<T>(task: (db: SQLite.SQLiteDatabase) => Promise<T>): Promise<T> {
      const db = await connect(name, keyHex);
      try {
        return await task(db!);
      } catch {
        await close(name);
        return task((await connect(name, keyHex))!);
      }
    }
    return {
      read: () =>
        run(async (db) => {
          const row = await db.getFirstAsync<{ value: string }>(
            'SELECT value FROM cache WHERE id = 1',
          );
          return row?.value ?? null;
        }),
      write: (value) =>
        run(async (db) => {
          await db.runAsync('INSERT OR REPLACE INTO cache (id, value) VALUES (1, ?)', value);
        }),
    };
  },
  remove,
  list,
};
