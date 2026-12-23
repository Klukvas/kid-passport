import { BlockList, isIP } from 'node:net';
import { z } from 'zod';

export const ENV = Symbol('ENV');

const optional = z.string().optional();
const flag = z.enum(['true', 'false', '1', '0']).optional();
const provider = <const T extends [string, ...string[]]>(...choices: T) =>
  z.enum(choices).optional();

/** Never zero: for Postgres and the pool that means "no limit". */
const wholeNumber = (min: number) => z.coerce.number().int().min(min).max(600_000);

const rawSchema = z.object({
  // Required on purpose: a forgotten NODE_ENV must not turn production into development.
  NODE_ENV: z.enum(['development', 'test', 'production']),
  PORT: z.coerce.number().int().min(0).max(65535).default(3001),
  WORKER_ENABLED: flag,
  TRUSTED_PROXIES: optional,
  DATABASE_URL: z.string(),
  // Pools and timeouts of one API process; `PrismaService` says what they are for.
  DB_POOL_MAX: wholeNumber(1).default(10),
  DB_POOL_ACQUIRE_TIMEOUT_MS: wholeNumber(100).default(5000),
  DB_LOCK_TIMEOUT_MS: wholeNumber(100).default(3000),
  DB_STATEMENT_TIMEOUT_MS: wholeNumber(100).default(10_000),
  // At least 4: the accounting of the page may hold three, one is left for the card.
  DB_PUBLIC_POOL_MAX: wholeNumber(4).default(4),
  DB_PUBLIC_ACQUIRE_TIMEOUT_MS: wholeNumber(100).default(2000),
  DB_PUBLIC_TIMEOUT_MS: wholeNumber(100).default(2000),
  MASTER_KEYS: z.string(),
  MASTER_KEY_ACTIVE: z.string(),
  APP_HMAC_KEY: z.string(),
  BRAND_NAME: optional,
  SUPPORT_EMAIL: optional,
  PUBLIC_WEB_URL: z.url().optional(),
  MAIL_PROVIDER: provider('fake', 'resend', 'disabled'),
  RESEND_API_KEY: optional,
  MAIL_FROM: optional,
  PUSH_PROVIDER: provider('fake', 'expo', 'disabled'),
  EXPO_ACCESS_TOKEN: optional,
  STORAGE_PROVIDER: provider('fs', 's3'),
  STORAGE_FS_PATH: optional,
  S3_ENDPOINT: z.url().optional(),
  S3_REGION: optional,
  S3_BUCKET: optional,
  S3_ACCESS_KEY_ID: optional,
  S3_SECRET_ACCESS_KEY: optional,
  S3_FORCE_PATH_STYLE: flag,
  CREEM_PROVIDER: provider('fake', 'creem', 'disabled'),
  CREEM_API_URL: z.url().optional(),
  CREEM_API_KEY: optional,
  CREEM_WEBHOOK_SECRET: optional,
  CREEM_PRODUCT_MONTHLY: optional,
  CREEM_PRODUCT_YEARLY: optional,
  REVENUECAT_PROVIDER: provider('fake', 'revenuecat', 'disabled'),
  REVENUECAT_API_URL: z.url().optional(),
  REVENUECAT_API_KEY: optional,
  REVENUECAT_WEBHOOK_AUTH: optional,
  REVENUECAT_WEBHOOK_HMAC_SECRET: optional,
  BILLING_SANDBOX_USER_IDS: optional,
  PARSER_PROVIDER: provider('fake', 'bedrock', 'disabled'),
  AWS_REGION: optional,
  AWS_ACCESS_KEY_ID: optional,
  AWS_SECRET_ACCESS_KEY: optional,
  BEDROCK_MODEL_ID: optional,
  REVIEW_LOGIN_EMAIL: z.email().optional(),
  REVIEW_LOGIN_CODE: z
    .string()
    .regex(/^\d{12}$/)
    .optional(),
  REVIEW_LOGIN_UNTIL: z.iso.datetime({ offset: true }).optional(),
  SENTRY_DSN: optional,
});

type Raw = z.infer<typeof rawSchema>;

export interface MasterKeys {
  active: string;
  byId: ReadonlyMap<string, Buffer>;
}

export type Env = Omit<Raw, 'MASTER_KEYS' | 'MASTER_KEY_ACTIVE' | 'APP_HMAC_KEY'> & {
  masterKeys: MasterKeys;
  appHmacKey: Buffer;
  workerEnabled: boolean;
  /** Addresses and CIDRs whose X-Forwarded-For entries are believed. */
  trustedProxies: readonly string[];
  billingSandboxUserIds: readonly string[];
  mailProvider: 'fake' | 'resend' | 'disabled';
  pushProvider: 'fake' | 'expo' | 'disabled';
  storageProvider: 'fs' | 's3';
  creemProvider: 'fake' | 'creem' | 'disabled';
  revenueCatProvider: 'fake' | 'revenuecat' | 'disabled';
  parserProvider: 'fake' | 'bedrock' | 'disabled';
};

export class EnvError extends Error {
  constructor(readonly problems: readonly string[]) {
    // Names only: a value must never reach a log.
    super(`Invalid environment:\n  ${problems.join('\n  ')}`);
    this.name = 'EnvError';
  }
}

const SAMPLE_SECRET =
  /change.?me|example|sample|dummy|fake|placeholder|your[-_]|secret123|password/i;

/**
 * Keys copied from documentation or typed by hand: few distinct bytes, plain readable text,
 * a counting sequence or a short block repeated.
 */
function isSampleKey(key: Buffer): boolean {
  const step = key[1]! - key[0]!;
  const sequential = key.every((byte, i) => i === 0 || ((byte - key[i - 1]! - step) & 0xff) === 0);
  const repeated = Array.from({ length: key.length / 2 }, (_, i) => i + 1).some((period) =>
    key.every((byte, i) => byte === key[i % period]),
  );
  const readable = key.every((byte) => byte >= 0x20 && byte < 0x7f);
  return new Set(key).size < 8 || readable || sequential || repeated;
}

const MAPPED_IPV4 = new BlockList();
MAPPED_IPV4.addSubnet('::ffff:0:0', 96, 'ipv6');

/**
 * A whole address or a range of proxies. Ranges that amount to "trust everyone" are refused:
 * IPv4 wider than /8 (also written as IPv4-mapped IPv6), IPv6 wider than /7 and any IPv6 range
 * that holds all of the mapped IPv4 addresses.
 */
function isProxyAddress(entry: string): boolean {
  const [address = '', prefix, ...rest] = entry.split('/');
  const family = isIP(address);
  if (!family || address.includes('%') || rest.length > 0) return false;
  if (prefix === undefined) return true;
  const bits = Number(prefix);
  if (!/^\d{1,3}$/.test(prefix) || bits > (family === 4 ? 32 : 128)) return false;
  if (family === 4) return bits >= 8;
  if (MAPPED_IPV4.check(address, 'ipv6')) return bits >= 96 + 8;
  const range = new BlockList();
  range.addSubnet(address, bits, 'ipv6');
  return bits >= 7 && !range.check('::ffff:0:0', 'ipv6');
}

function decodeKey(value: string): Buffer | null {
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(value)) return null;
  return Buffer.from(value, 'base64');
}

export function loadEnv(source: Record<string, string | undefined>): Env {
  // An empty string counts as unset: .env.example lists every name with an empty value.
  const set = Object.fromEntries(Object.entries(source).filter(([, v]) => v?.trim()));
  const parsed = rawSchema.safeParse(set);
  if (!parsed.success) {
    throw new EnvError(
      parsed.error.issues.map((issue) => {
        const name = String(issue.path[0]);
        return `${name}: ${set[name] ? 'invalid' : 'missing'}`;
      }),
    );
  }
  const raw = parsed.data;
  const production = raw.NODE_ENV === 'production';
  const problems: string[] = [];

  const byId = new Map<string, Buffer>();
  for (const entry of raw.MASTER_KEYS.split(',')) {
    const [id, value, ...rest] = entry.trim().split(':');
    const key = value ? decodeKey(value) : null;
    if (!id || !/^[A-Za-z0-9_-]{1,32}$/.test(id) || !key || rest.length > 0) {
      problems.push('MASTER_KEYS: expected "id:base64,id:base64"');
    } else if (key.length !== 32) {
      problems.push(`MASTER_KEYS: key "${id}" must be 32 bytes`);
    } else if (byId.has(id)) {
      problems.push(`MASTER_KEYS: duplicate id "${id}"`);
    } else {
      if (production && isSampleKey(key))
        problems.push(`MASTER_KEYS: key "${id}" is a sample value`);
      byId.set(id, key);
    }
  }
  if (!byId.has(raw.MASTER_KEY_ACTIVE))
    problems.push('MASTER_KEY_ACTIVE: not listed in MASTER_KEYS');

  const appHmacKey = decodeKey(raw.APP_HMAC_KEY) ?? Buffer.alloc(0);
  if (appHmacKey.length < 32) problems.push('APP_HMAC_KEY: at least 32 bytes in base64');
  else if (production && isSampleKey(appHmacKey)) problems.push('APP_HMAC_KEY: sample value');
  if (production && [...byId.values()].some((key) => key.equals(appHmacKey.subarray(0, 32)))) {
    problems.push('APP_HMAC_KEY: must differ from every master key');
  }

  const proxies = (raw.TRUSTED_PROXIES ?? 'none').trim();
  const trustedProxies = proxies === 'none' ? [] : proxies.split(',').map((entry) => entry.trim());
  if (!trustedProxies.every(isProxyAddress)) {
    problems.push('TRUSTED_PROXIES: expected addresses or CIDRs, or "none"');
  }

  const env: Env = {
    ...raw,
    masterKeys: { active: raw.MASTER_KEY_ACTIVE, byId },
    appHmacKey,
    workerEnabled: raw.WORKER_ENABLED
      ? raw.WORKER_ENABLED === 'true' || raw.WORKER_ENABLED === '1'
      : raw.NODE_ENV !== 'test',
    trustedProxies,
    billingSandboxUserIds: (raw.BILLING_SANDBOX_USER_IDS ?? '')
      .split(',')
      .map((id) => id.trim().toLowerCase())
      .filter(Boolean),
    mailProvider: raw.MAIL_PROVIDER ?? 'fake',
    pushProvider: raw.PUSH_PROVIDER ?? 'fake',
    storageProvider: raw.STORAGE_PROVIDER ?? 'fs',
    creemProvider: raw.CREEM_PROVIDER ?? 'fake',
    revenueCatProvider: raw.REVENUECAT_PROVIDER ?? 'fake',
    parserProvider: raw.PARSER_PROVIDER ?? 'fake',
  };

  const need = (...names: (keyof Raw)[]) => {
    for (const name of names) if (!raw[name]) problems.push(`${name}: missing`);
  };
  const review = ['REVIEW_LOGIN_EMAIL', 'REVIEW_LOGIN_CODE', 'REVIEW_LOGIN_UNTIL'] as const;
  if (review.some((name) => raw[name])) need(...review);
  if (env.mailProvider === 'resend') need('RESEND_API_KEY', 'MAIL_FROM');
  if (env.storageProvider === 's3') {
    need('S3_REGION', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY');
  }
  if (env.creemProvider === 'creem') {
    need('CREEM_API_URL', 'CREEM_API_KEY', 'CREEM_WEBHOOK_SECRET');
    need('CREEM_PRODUCT_MONTHLY', 'CREEM_PRODUCT_YEARLY');
  }
  if (env.revenueCatProvider === 'revenuecat') {
    need('REVENUECAT_API_KEY', 'REVENUECAT_WEBHOOK_AUTH');
    if (production) need('REVENUECAT_WEBHOOK_HMAC_SECRET');
  }
  if (env.parserProvider === 'bedrock') {
    need('AWS_REGION', 'BEDROCK_MODEL_ID');
    if (raw.AWS_REGION && !raw.AWS_REGION.startsWith('eu-')) problems.push('AWS_REGION: EU only');
    if (raw.BEDROCK_MODEL_ID?.startsWith('global.')) problems.push('BEDROCK_MODEL_ID: EU only');
  }

  if (production) {
    need('PUBLIC_WEB_URL', 'TRUSTED_PROXIES');
    if (raw.PUBLIC_WEB_URL && !raw.PUBLIC_WEB_URL.startsWith('https://')) {
      problems.push('PUBLIC_WEB_URL: https required');
    }
    const integrations = [
      'MAIL_PROVIDER',
      'PUSH_PROVIDER',
      'STORAGE_PROVIDER',
      'CREEM_PROVIDER',
      'REVENUECAT_PROVIDER',
      'PARSER_PROVIDER',
    ] as const;
    // Each one is chosen explicitly: a real provider or "disabled".
    for (const name of integrations) {
      need(name);
      if (raw[name] === 'fake') problems.push(`${name}: fakes are not allowed in production`);
    }
    if (env.storageProvider === 'fs') need('STORAGE_FS_PATH');
    const secrets = [
      'RESEND_API_KEY',
      'EXPO_ACCESS_TOKEN',
      'S3_SECRET_ACCESS_KEY',
      'CREEM_API_KEY',
      'CREEM_WEBHOOK_SECRET',
      'REVENUECAT_API_KEY',
      'REVENUECAT_WEBHOOK_AUTH',
      'REVENUECAT_WEBHOOK_HMAC_SECRET',
      'AWS_SECRET_ACCESS_KEY',
      'REVIEW_LOGIN_CODE',
    ] as const;
    for (const name of secrets) {
      if (raw[name] && SAMPLE_SECRET.test(raw[name])) problems.push(`${name}: sample value`);
    }
  }

  if (problems.length > 0) throw new EnvError(problems);
  return env;
}
