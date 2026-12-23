import 'reflect-metadata';
import { loadRootDotenv } from '../core/config/dotenv.js';
import { loadEnv } from '../core/config/env.js';
import { FamilyCryptoService } from '../core/crypto/family-crypto.service.js';
import { PrismaService } from '../core/prisma/prisma.service.js';

loadRootDotenv();
const env = loadEnv(process.env);
// Re-wrapping walks every family key; it may wait longer than a request.
const prisma = new PrismaService({
  ...env,
  DB_LOCK_TIMEOUT_MS: 30_000,
  DB_STATEMENT_TIMEOUT_MS: 120_000,
});
const crypto = new FamilyCryptoService(prisma, env);
try {
  await crypto.checkMasterKeys();
  const count = await crypto.rewrap();
  process.stdout.write(`re-wrapped ${count} family keys with "${env.masterKeys.active}"\n`);
} finally {
  await prisma.$disconnect();
}
