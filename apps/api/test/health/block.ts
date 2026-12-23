import { Client } from 'pg';
import { vi } from 'vitest';
import { type TestApp } from '../helpers/app.js';

/**
 * A transaction on a connection of its own, outside the pool of the application: it holds locks
 * and changes rows while a request is under way.
 */
export async function openBlocker(t: TestApp) {
  const client = new Client({ connectionString: t.env.DATABASE_URL });
  await client.connect();
  await client.query('BEGIN');
  return {
    query: (sql: string, values: unknown[] = []) => client.query(sql, values),
    /** Until another session of this database waits for a lock, or `done` settles. */
    async waitForWaiter(done: Promise<unknown>): Promise<void> {
      let settled = false;
      void done.then(
        () => (settled = true),
        () => (settled = true),
      );
      await vi.waitFor(async () => {
        if (settled) return;
        // Inside a transaction the activity view is frozen until it is cleared.
        await client.query('SELECT pg_stat_clear_snapshot()');
        const { rows } = await client.query(
          `SELECT 1 FROM pg_stat_activity
           WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        if (rows.length === 0) throw new Error('nobody is waiting yet');
      }, 10_000);
    },
    async commit(): Promise<void> {
      await client.query('COMMIT');
    },
    async close(): Promise<void> {
      await client.end().catch(() => undefined);
    },
  };
}
