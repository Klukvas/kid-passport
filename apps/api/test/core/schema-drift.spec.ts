import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { createTestDatabase } from '../helpers/database.js';

const prisma = createRequire(import.meta.url).resolve('prisma/build/index.js');

describe('migrations', () => {
  it('build exactly the schema that the client is generated from', async () => {
    // A difference exits with code 2, which rejects.
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [
        prisma,
        'migrate',
        'diff',
        '--from-config-datasource',
        '--to-schema',
        'prisma/schema.prisma',
      ],
      {
        cwd: fileURLToPath(new URL('../..', import.meta.url)),
        env: { ...process.env, DATABASE_URL: await createTestDatabase() },
      },
    );
    expect(stdout).toContain('No difference detected.');
  });
});
