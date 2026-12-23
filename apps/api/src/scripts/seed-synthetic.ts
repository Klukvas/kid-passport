import 'reflect-metadata';
import { createApp } from '../app.js';
import { loadRootDotenv } from '../core/config/dotenv.js';
import { loadEnv } from '../core/config/env.js';
import { FamilyCryptoService } from '../core/crypto/family-crypto.service.js';
import { PrismaService } from '../core/prisma/prisma.service.js';
import { STORAGE, type Storage } from '../core/storage/storage.js';
import { seedSynthetic } from './synthetic-data.js';

loadRootDotenv();
const env = loadEnv({ ...process.env, WORKER_ENABLED: 'false' });
if (env.NODE_ENV === 'production') {
  process.stderr.write('synthetic data is refused in production\n');
  process.exit(1);
}
const app = await createApp(env, { logger: false });
await app.init();
try {
  const { families } = await seedSynthetic({
    env,
    prisma: app.get(PrismaService),
    crypto: app.get(FamilyCryptoService),
    storage: app.get<Storage>(STORAGE),
  });
  process.stdout.write(families ? `created ${families} families\n` : 'synthetic data exists\n');
} finally {
  await app.close();
}
