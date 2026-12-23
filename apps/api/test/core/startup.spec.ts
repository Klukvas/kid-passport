import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { EnvError, loadEnv } from '../../src/core/config/env.js';
import { createTestDatabase } from '../helpers/database.js';
import { masterKey, testVariables } from '../helpers/env.js';

const production = (overrides: Record<string, string | undefined> = {}) => ({
  ...testVariables('postgresql://app@db.internal/app'),
  NODE_ENV: 'production',
  PUBLIC_WEB_URL: 'https://kidpassport.test',
  MAIL_PROVIDER: 'disabled',
  PUSH_PROVIDER: 'disabled',
  STORAGE_PROVIDER: 'fs',
  CREEM_PROVIDER: 'disabled',
  REVENUECAT_PROVIDER: 'disabled',
  PARSER_PROVIDER: 'disabled',
  TRUSTED_PROXIES: 'none',
  ...overrides,
});

const problems = (variables: Record<string, string | undefined>): string => {
  try {
    loadEnv(variables);
    return '';
  } catch (error) {
    if (!(error instanceof EnvError)) throw error;
    return error.problems.join('\n');
  }
};

describe('environment', () => {
  it('accepts a complete production setup', () => {
    expect(problems(production())).toBe('');
  });

  it('requires NODE_ENV', () => {
    expect(problems(production({ NODE_ENV: undefined }))).toContain('NODE_ENV: missing');
  });

  it('treats empty values as unset', () => {
    const env = loadEnv(testVariables('postgresql://x@y/z', { MAIL_PROVIDER: '', PORT: '' }));
    expect(env.mailProvider).toBe('fake');
    expect(env.PORT).toBe(3001);
    expect(problems(production({ APP_HMAC_KEY: '' }))).toContain('APP_HMAC_KEY: missing');
  });

  it.each(['MAIL', 'PUSH', 'CREEM', 'REVENUECAT', 'PARSER'])(
    'refuses a fake or unnamed %s provider in production',
    (name) => {
      expect(problems(production({ [`${name}_PROVIDER`]: 'fake' }))).toContain('fakes are not');
      expect(problems(production({ [`${name}_PROVIDER`]: undefined }))).toContain('missing');
    },
  );

  it('refuses missing, short and sample keys', () => {
    const key = (buffer: Buffer) => `k1:${buffer.toString('base64')}`;
    expect(problems(production({ MASTER_KEYS: undefined }))).toContain('MASTER_KEYS: missing');
    expect(problems(production({ MASTER_KEYS: key(randomBytes(16)) }))).toContain('32 bytes');
    expect(problems(production({ MASTER_KEYS: key(Buffer.alloc(32)) }))).toContain('sample');
    expect(
      problems(production({ MASTER_KEYS: key(Buffer.from('0123456789abcdef0123456789abcdef')) })),
    ).toContain('sample');
    expect(problems(production({ MASTER_KEY_ACTIVE: 'k9' }))).toContain('not listed');
    expect(
      problems(production({ APP_HMAC_KEY: Buffer.alloc(32, 1).toString('base64') })),
    ).toContain('APP_HMAC_KEY: sample');
  });

  it('refuses counting and repeating keys, and one key used twice', () => {
    const master = (buffer: Buffer) => `k1:${buffer.toString('base64')}`;
    const counting = Buffer.from(Array.from({ length: 32 }, (_, i) => i));
    const falling = Buffer.from(Array.from({ length: 32 }, (_, i) => 200 - 3 * i));
    const block = randomBytes(16);
    for (const key of [counting, falling, Buffer.concat([block, block])]) {
      expect(problems(production({ MASTER_KEYS: master(key) }))).toContain('"k1" is a sample');
      expect(problems(production({ APP_HMAC_KEY: key.toString('base64') }))).toContain(
        'APP_HMAC_KEY: sample',
      );
    }
    const shared = randomBytes(32);
    expect(
      problems(
        production({ MASTER_KEYS: master(shared), APP_HMAC_KEY: shared.toString('base64') }),
      ),
    ).toContain('must differ');
  });

  it('requires the trusted proxies in production and accepts only addresses', () => {
    expect(problems(production({ TRUSTED_PROXIES: undefined }))).toContain(
      'TRUSTED_PROXIES: missing',
    );
    expect(problems(production({ TRUSTED_PROXIES: '10.0.0.1, fd00::/8' }))).toBe('');
    for (const value of ['1', 'loopback', '10.0.0.0/33', '0.0.0.0/0', '10.0.0.1,']) {
      expect(problems(production({ TRUSTED_PROXIES: value }))).toContain('TRUSTED_PROXIES');
    }
  });

  it('refuses proxy ranges that amount to trusting everyone', () => {
    const report = (value: string) => problems(production({ TRUSTED_PROXIES: value }));
    for (const value of [
      '0.0.0.0/1',
      '128.0.0.0/7',
      '::/1',
      '::/8',
      '::/80',
      '::ffff:0:0/96',
      '::ffff:0.0.0.0/96',
      '::ffff:0:0/97',
      '10.0.0.1, ::ffff:128.0.0.0/103',
    ]) {
      expect(report(value), value).toContain('TRUSTED_PROXIES');
    }
    for (const value of [
      '10.0.0.0/8',
      '::ffff:10.0.0.0/104',
      '::ffff:10.0.0.1',
      'fc00::/7',
      '2001:db8::/32',
      '::1',
    ]) {
      expect(report(value), value).toBe('');
    }
  });

  it('refuses sample secrets, plain http and a missing RevenueCat HMAC without echoing values', () => {
    const report = problems(
      production({
        PUBLIC_WEB_URL: 'http://kidpassport.test',
        MAIL_PROVIDER: 'resend',
        RESEND_API_KEY: 'changeme-please',
        MAIL_FROM: 'a@b.test',
        REVENUECAT_PROVIDER: 'revenuecat',
        REVENUECAT_API_KEY: 'appl_9f8a7b6c5d4e',
        REVENUECAT_WEBHOOK_AUTH: 'Bearer 8d7f6a5s4d3f2g1h',
      }),
    );
    expect(report).toContain('https required');
    expect(report).toContain('RESEND_API_KEY: sample value');
    expect(report).toContain('REVENUECAT_WEBHOOK_HMAC_SECRET: missing');
    expect(report).not.toContain('changeme');
  });

  it('keeps document reading inside the EU and the review login complete', () => {
    const report = problems(
      production({
        PARSER_PROVIDER: 'bedrock',
        AWS_REGION: 'us-east-1',
        BEDROCK_MODEL_ID: 'global.some-model',
        REVIEW_LOGIN_EMAIL: 'review@kidpassport.test',
      }),
    );
    expect(report).toContain('AWS_REGION: EU only');
    expect(report).toContain('BEDROCK_MODEL_ID: EU only');
    expect(report).toContain('REVIEW_LOGIN_CODE: missing');
  });
});

describe('test mailbox', () => {
  async function statusFor(nodeEnv: string) {
    const env = loadEnv(testVariables(await createTestDatabase(), { NODE_ENV: nodeEnv }));
    const app = await createApp(env, { logger: false });
    await app.init();
    const { status } = await request(app.getHttpServer()).get('/v1/test/mailbox');
    await app.close();
    return status;
  }

  it('exists only under NODE_ENV=test', async () => {
    expect(await statusFor('test')).toBe(200);
    expect(await statusFor('development')).toBe(404);
  });

  it('does not start when family keys need a master key that is not configured', async () => {
    const url = await createTestDatabase();
    const start = async (keys: string) => {
      const env = loadEnv(testVariables(url, { MASTER_KEYS: keys, MASTER_KEY_ACTIVE: 'k1' }));
      const app = await createApp(env, { logger: false });
      await app.init();
      return app;
    };
    const app = await start(`k1:${masterKey()}`);
    const { PrismaService } = await import('../../src/core/prisma/prisma.service.js');
    const { FamilyCryptoService } = await import('../../src/core/crypto/family-crypto.service.js');
    const { createFamily } = await import('../helpers/factories.js');
    await app.get(FamilyCryptoService).createKey(await createFamily(app.get(PrismaService)));
    await app.close();
    await expect(start(`k1:${masterKey()}`)).rejects.toThrow(/does not unwrap/);
  });
});
