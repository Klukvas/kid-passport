import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Client } from 'pg';
import { type TestProject } from 'vitest/node';
import { loadRootDotenv } from '../../src/core/config/dotenv.js';

declare module 'vitest' {
  export interface ProvidedContext {
    database: { adminUrl: string; prefix: string; template: string };
  }
}

export default async function setup(project: TestProject) {
  loadRootDotenv();
  const port = process.env.POSTGRES_PORT ?? '5432';
  const configured = new URL(
    process.env.TEST_DATABASE_URL || `postgresql://postgres@127.0.0.1:${port}/kp_test`,
  );
  // The configured name is only a prefix: nothing existing is ever written to or dropped.
  const prefix = `${configured.pathname.slice(1) || 'kp_test'}_${process.pid}_${Date.now() % 100_000}`;
  const template = `${prefix}_template`;
  const admin = new URL(configured);
  admin.pathname = '/postgres';

  await query(admin.href, [`CREATE DATABASE "${template}"`]);
  const url = new URL(configured);
  url.pathname = `/${template}`;
  const prismaCli = createRequire(import.meta.url).resolve('prisma/build/index.js');
  await promisify(execFile)(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    env: { ...process.env, DATABASE_URL: url.href },
  });
  project.provide('database', { adminUrl: admin.href, prefix, template });

  return async () => {
    const client = new Client({ connectionString: admin.href });
    await client.connect();
    const { rows } = await client.query<{ datname: string }>(
      'SELECT datname FROM pg_database WHERE starts_with(datname, $1)',
      [prefix],
    );
    for (const { datname } of rows) await client.query(`DROP DATABASE "${datname}" WITH (FORCE)`);
    await client.end();
  };
}

async function query(url: string, statements: string[]): Promise<void> {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    for (const statement of statements) await client.query(statement);
  } finally {
    await client.end();
  }
}
