import { RequestMethod, type LoggerService } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { type NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module.js';
import { type Env } from './core/config/env.js';
import { requestContext } from './core/http/request-context.js';
import { RedactingLogger } from './core/logging/logger.js';

/** The configured application, not yet listening. Tests use the same function. */
export async function createApp(
  env: Env,
  options: { logger?: LoggerService | false; module?: unknown } = {},
): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(
    (options.module as typeof AppModule | undefined) ?? AppModule.forRoot(env),
    { rawBody: true, abortOnError: false, logger: options.logger ?? new RedactingLogger() },
  );
  app.set('trust proxy', env.trustedProxies.length > 0 ? [...env.trustedProxies] : false);
  app.disable('x-powered-by');
  app.use(requestContext);
  app.use(cookieParser());
  // The public emergency page is the one route outside /v1.
  app.setGlobalPrefix('v1', { exclude: [{ path: 'e/:token', method: RequestMethod.ALL }] });
  return app;
}
