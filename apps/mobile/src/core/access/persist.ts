import { dehydrate, hydrate, type Query, type QueryClient } from '@tanstack/react-query';
import { type FamilyCache } from './familyCache';

/**
 * What may reach the disk, as the third part of `['family', familyId, resource, ...]`.
 * Documents, parse drafts and tokens are deliberately absent.
 */
export const CACHED_RESOURCES = [
  'children',
  'emergencyCard',
  'allergies',
  'contacts',
  'upcoming',
] as const;

export const familyKey = (familyId: string, ...rest: unknown[]) => ['family', familyId, ...rest];

export function isPersistable(query: Pick<Query, 'queryKey' | 'state'>, familyId: string): boolean {
  const [scope, id, resource] = query.queryKey;
  return (
    query.state.status === 'success' &&
    scope === 'family' &&
    id === familyId &&
    (CACHED_RESOURCES as readonly unknown[]).includes(resource)
  );
}

export async function restoreQueries(client: QueryClient, cache: FamilyCache): Promise<void> {
  for (const familyId of Object.keys(cache.families())) {
    try {
      const raw = await cache.read(familyId);
      if (raw) hydrate(client, JSON.parse(raw));
    } catch {
      // A damaged cache is only a cache: the server has the data.
    }
  }
}

export async function saveQueries(client: QueryClient, cache: FamilyCache): Promise<void> {
  for (const familyId of Object.keys(cache.families())) {
    // Taken together with the data: a role that changes meanwhile rejects the write.
    const stamp = cache.stamp(familyId);
    const state = dehydrate(client, {
      shouldDehydrateQuery: (query) => isPersistable(query, familyId),
      shouldDehydrateMutation: () => false,
    });
    await cache.write(familyId, JSON.stringify(state), stamp);
  }
}

/** Saves shortly after the cached data changes; returns the unsubscribe function. */
export function persistQueries(client: QueryClient, cache: FamilyCache, delayMs = 1000) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') return;
    clearTimeout(timer);
    timer = setTimeout(() => void saveQueries(client, cache).catch(() => undefined), delayMs);
  });
  return () => {
    clearTimeout(timer);
    unsubscribe();
  };
}
