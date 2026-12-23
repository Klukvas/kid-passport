import { Logger } from '@nestjs/common';
import * as Sentry from '@sentry/nestjs';
import { redact } from '../logging/redact.js';

const logger = new Logger('Monitoring');

export interface ErrorContext {
  /** Route template, never the requested URL. */
  route?: string;
  requestId?: string;
  code?: string;
  jobKind?: string;
}

/** Keeps the error type, code, stack positions and route; everything else is discarded. */
export function scrubEvent(event: Sentry.ErrorEvent): Sentry.ErrorEvent {
  return {
    type: undefined,
    event_id: event.event_id,
    timestamp: event.timestamp,
    level: event.level,
    release: event.release,
    environment: event.environment,
    platform: event.platform,
    message: event.message ? redact(event.message) : undefined,
    tags: event.tags,
    exception: event.exception && {
      values: event.exception.values?.map((value) => ({
        type: value.type,
        stacktrace: value.stacktrace && {
          frames: value.stacktrace.frames?.map(({ filename, function: fn, lineno, colno }) => ({
            filename,
            function: fn,
            lineno,
            colno,
          })),
        },
      })),
    },
  };
}

export function initMonitoring(dsn: string | undefined, environment: string): void {
  if (!dsn) return;
  Sentry.init({
    dsn,
    environment,
    // Sentry 11 collects these by default; `sendDefaultPii` no longer exists.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      genAI: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
      frameContextLines: 0,
    },
    // Default integrations collect requests, console output and breadcrumbs.
    defaultIntegrations: false,
    beforeBreadcrumb: () => null,
    beforeSend: scrubEvent,
  });
}

export function captureError(error: unknown, context: ErrorContext = {}): void {
  Sentry.captureException(error, { tags: { ...context } });
}

/** An alert without an exception: a dead job, an unknown family in a payment. */
export function captureSignal(name: string, tags: Record<string, string> = {}): void {
  logger.warn(`signal ${name}`);
  Sentry.captureMessage(name, { level: 'warning', tags });
}
