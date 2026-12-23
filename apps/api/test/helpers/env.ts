import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const masterKey = () => randomBytes(32).toString('base64');

export function testVariables(
  databaseUrl: string,
  overrides: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  return {
    NODE_ENV: 'test',
    DATABASE_URL: databaseUrl,
    MASTER_KEYS: `k1:${masterKey()}`,
    MASTER_KEY_ACTIVE: 'k1',
    APP_HMAC_KEY: masterKey(),
    PUBLIC_WEB_URL: 'https://web.test',
    STORAGE_FS_PATH: join(tmpdir(), `kp-test-${randomBytes(6).toString('hex')}`),
    ...overrides,
  };
}
