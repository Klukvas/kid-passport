import 'reflect-metadata';
import { createApp } from './app.js';
import { loadRootDotenv } from './core/config/dotenv.js';
import { loadEnv } from './core/config/env.js';
import { initMonitoring } from './core/monitoring/monitoring.js';

loadRootDotenv();
const env = loadEnv(process.env);
initMonitoring(env.SENTRY_DSN, env.NODE_ENV);
const app = await createApp(env);
app.enableShutdownHooks();
await app.listen(env.PORT);
