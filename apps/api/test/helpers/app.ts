import 'reflect-metadata';
import { rm } from 'node:fs/promises';
import { type LoggerService, type Type } from '@nestjs/common';
import { type NestExpressApplication } from '@nestjs/platform-express';
import { createApp } from '../../src/app.js';
import { AppModule } from '../../src/app.module.js';
import { loadEnv, type Env } from '../../src/core/config/env.js';
import { PrismaService } from '../../src/core/prisma/prisma.service.js';
import { createTestDatabase } from './database.js';
import { testVariables } from './env.js';

export interface TestApp {
  app: NestExpressApplication;
  env: Env;
  prisma: PrismaService;
  server: ReturnType<NestExpressApplication['getHttpServer']>;
  close(): Promise<void>;
}

class TestModule {}

export async function startApp(
  options: {
    variables?: Record<string, string | undefined>;
    controllers?: Type[];
    providers?: Type[];
    logger?: LoggerService;
  } = {},
): Promise<TestApp> {
  const env = loadEnv(testVariables(await createTestDatabase(), options.variables));
  const app = await createApp(env, {
    logger: options.logger ?? false,
    module: {
      module: TestModule,
      imports: [AppModule.forRoot(env)],
      controllers: options.controllers ?? [],
      providers: options.providers ?? [],
    },
  });
  await app.init();
  return {
    app,
    env,
    prisma: app.get(PrismaService),
    server: app.getHttpServer(),
    async close() {
      await app.close();
      await rm(env.STORAGE_FS_PATH!, { recursive: true, force: true });
    },
  };
}
