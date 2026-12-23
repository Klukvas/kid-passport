/**
 * The API with fake providers on an isolated database, for end-to-end tests of the clients.
 *
 *   POSTGRES_PORT=5434 node apps/api/dist/scripts/e2e-server.js --port 3101
 *
 * Options: --port (3101), --web-origin (http://localhost:3000, for cookie sessions).
 * E2E_DATABASE_URL points at another Postgres. The database kp_e2e_<port> is recreated on every
 * start and dropped on SIGINT/SIGTERM. The root .env is not read.
 */
import 'reflect-metadata';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Client } from 'pg';
import { createApp } from '../app.js';
import { loadEnv } from '../core/config/env.js';

const { values } = parseArgs({
  options: {
    port: { type: 'string', default: '3101' },
    'web-origin': { type: 'string', default: 'http://localhost:3000' },
  },
});
const port = Number(values.port);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('--port: 1-65535');

const server = new URL(
  process.env.E2E_DATABASE_URL ??
    `postgresql://postgres@127.0.0.1:${process.env.POSTGRES_PORT ?? '5432'}/postgres`,
);
const database = `kp_e2e_${port}`;
const url = new URL(server);
url.pathname = `/${database}`;

async function admin(statement: string): Promise<void> {
  const client = new Client({ connectionString: server.href });
  await client.connect();
  try {
    await client.query(statement);
  } finally {
    await client.end();
  }
}

await admin(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
await admin(`CREATE DATABASE "${database}"`);
execFileSync(
  process.execPath,
  [createRequire(import.meta.url).resolve('prisma/build/index.js'), 'migrate', 'deploy'],
  {
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    env: { ...process.env, DATABASE_URL: url.href },
    stdio: ['ignore', 'ignore', 'inherit'],
  },
);

const storage = await mkdtemp(join(tmpdir(), 'kp-e2e-'));
const key = () => randomBytes(32).toString('base64');
const env = loadEnv({
  NODE_ENV: 'test',
  PORT: String(port),
  WORKER_ENABLED: 'true',
  DATABASE_URL: url.href,
  MASTER_KEYS: `e2e:${key()}`,
  MASTER_KEY_ACTIVE: 'e2e',
  APP_HMAC_KEY: key(),
  PUBLIC_WEB_URL: values['web-origin'],
  STORAGE_FS_PATH: storage,
});
const app = await createApp(env);
await app.listen(port, '127.0.0.1');
process.stdout.write(`e2e api ready on http://127.0.0.1:${port}\n`);

async function stop(): Promise<void> {
  await app.close();
  await admin(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
  await rm(storage, { recursive: true, force: true });
  process.exit(0);
}
process.once('SIGINT', () => void stop());
process.once('SIGTERM', () => void stop());
