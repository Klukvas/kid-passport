import * as Sentry from '@sentry/react-native';
import { routeTemplate, scrubEvent } from './scrub';

const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;

export function initMonitoring(): void {
  if (!dsn) return;
  Sentry.init({
    dsn,
    sendDefaultPii: false,
    maxBreadcrumbs: 0,
    beforeSend: (event) => scrubEvent(event),
    beforeBreadcrumb: () => null,
  });
}

/** `code` is a fixed identifier, never a message built from data. */
export function reportError(code: string, route?: string): void {
  if (!dsn) return;
  Sentry.captureMessage(code, {
    level: 'error',
    tags: { code, ...(route ? { route: routeTemplate(route) } : {}) },
  });
}
