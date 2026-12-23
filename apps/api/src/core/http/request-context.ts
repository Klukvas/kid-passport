import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { type NextFunction, type Request, type Response } from 'express';
import { redactPath } from '../logging/redact.js';

const logger = new Logger('Http');

export function requestContext(request: Request, response: Response, next: NextFunction): void {
  const started = Date.now();
  request.requestId = randomUUID();
  response.setHeader('X-Request-Id', request.requestId);
  // Personal data must not stay in any HTTP cache.
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.on('finish', () => {
    // The route template where one matched, so that ids and tokens stay out.
    const path =
      (request.route as { path?: string } | undefined)?.path ?? redactPath(request.originalUrl);
    logger.log(
      `${request.method} ${path} ${response.statusCode} ${Date.now() - started}ms ${request.requestId}`,
    );
  });
  next();
}
