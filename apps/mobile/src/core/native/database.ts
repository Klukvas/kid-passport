import * as SQLite from 'expo-sqlite';
import { type DatabaseDriver } from './types';

const connections = new Map<string, SQLite.SQLiteDatabase>();

async function close(name: string): Promise<void> {
  const db = connections.get(name);
  connections.delete(name);
  await db?.closeAsync();
}

async function remove(name: string): Promise<void> {
  await close(name);
  try {
    await SQLite.deleteDatabaseAsync(name);
  } catch {
    // Nothing to delete.
  }
}

async function connect(name: string, keyHex: string): Promise<SQLite.SQLiteDatabase | null> {
  const open = connections.get(name);
  if (open) return open;
  if (!/^[0-9a-f]{64}$/.test(keyHex)) return null;
  const db = await SQLite.openDatabaseAsync(name, { useNewConnection: true });
  connections.set(name, db);
  await db.execAsync(`PRAGMA key = "x'${keyHex}'"`);
  // Without SQLCipher `PRAGMA key` is silently ignored and the file would be plain text.
  const cipher = await db.getFirstAsync<{ cipher_version?: string }>('PRAGMA cipher_version');
  if (!cipher?.cipher_version) {
    await remove(name);
    return null;
  }
  await db.execAsync('CREATE TABLE IF NOT EXISTS cache (id INTEGER PRIMARY KEY, value TEXT)');
  return db;
}

export const database: DatabaseDriver = {
  async open(name, keyHex) {
    const db = await connect(name, keyHex);
    if (!db) return null;
    return {
      async read() {
        const row = await db.getFirstAsync<{ value: string }>(
          'SELECT value FROM cache WHERE id = 1',
        );
        return row?.value ?? null;
      },
      async write(value) {
        await db.runAsync('INSERT OR REPLACE INTO cache (id, value) VALUES (1, ?)', value);
      },
    };
  },
  remove,
};
