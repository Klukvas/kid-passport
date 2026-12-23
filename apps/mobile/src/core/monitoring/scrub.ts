interface EventLike {
  event_id?: string;
  timestamp?: number;
  level?: string;
  release?: string;
  dist?: string;
  platform?: string;
  tags?: Record<string, unknown>;
  exception?: { values?: { type?: string; stacktrace?: unknown }[] };
}

/** A route template has no identifiers: ids are replaced before anything leaves the device. */
export function routeTemplate(path: string): string {
  return path
    .replace(/[?#].*$/, '')
    .replace(/\/(i|e|downloads|invite)\/[^/]+/g, '/$1/:token')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id');
}

/**
 * Keeps only the error code, the route template and the version. Messages, breadcrumbs, user,
 * request and device context may all carry personal data, so the event is rebuilt from scratch.
 */
export function scrubEvent<T extends EventLike>(event: T): T {
  const { code, route } = event.tags ?? {};
  const clean: EventLike = {
    event_id: event.event_id,
    timestamp: event.timestamp,
    level: event.level,
    release: event.release,
    dist: event.dist,
    platform: event.platform,
    tags: {
      ...(typeof code === 'string' ? { code } : {}),
      ...(typeof route === 'string' ? { route: routeTemplate(route) } : {}),
    },
    exception: {
      values: event.exception?.values?.map(({ type, stacktrace }) => ({ type, stacktrace })),
    },
  };
  return clean as T;
}
