import {
  childListSchema,
  childResponseSchema,
  todayIn,
  type ChildDetail,
  type ChildSummary,
  type Role,
} from '@kp/shared';
import { useQuery } from '@tanstack/react-query';
import { familyKey } from '../../core/access/persist';
import { api, familyCache, meAccessQuery, queryClient } from '../../core/services';
import { useSession } from '../../core/session/useSession';
import { type CurrentFamily } from '../../core/session/useFamily';

export type Child = ChildSummary | ChildDetail;

export const isDetail = (child: Child): child is ChildDetail => 'birthDate' in child;

export const familyPath = (familyId: string) => `/families/${familyId}`;
export const childPath = (familyId: string, childId: string) =>
  `${familyPath(familyId)}/children/${childId}`;

export const deviceToday = () =>
  todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', new Date());

/**
 * The family of the person, and whether it is still unknown. "No family" and "not loaded yet"
 * must not look the same: the first one offers to create a child.
 */
export function useFamily() {
  const { status } = useSession();
  const query = useQuery({ ...meAccessQuery, enabled: status === 'signedIn' });
  let family: CurrentFamily | null = query.data?.families[0] ?? null;
  if (!query.data) {
    const [cached] = Object.entries(familyCache.families());
    if (cached) family = { familyId: cached[0], role: cached[1].role as Role, isOwner: false };
  }
  return { family, unknown: !family && !query.data, query };
}

export const childrenQuery = (familyId: string | undefined) => ({
  queryKey: familyKey(familyId ?? '', 'children'),
  queryFn: async (): Promise<Child[]> =>
    (await api.request(`${familyPath(familyId!)}/children`, { schema: childListSchema })).children,
  enabled: Boolean(familyId),
});

export const useChildren = (familyId: string | undefined) => useQuery(childrenQuery(familyId));

/** A child and its place among the siblings, which gives the cover its colour. */
export function useChild(familyId: string | undefined, childId: string) {
  const query = useChildren(familyId);
  const position = query.data?.findIndex((child) => child.id === childId) ?? -1;
  return { query, child: query.data?.[position], position: Math.max(position, 0) };
}

export async function createChild(familyId: string, body: object) {
  const child = await api.request(`${familyPath(familyId)}/children`, {
    method: 'POST',
    body,
    schema: childResponseSchema,
  });
  await queryClient.invalidateQueries({ queryKey: familyKey(familyId, 'children') });
  return child;
}

export const refreshChildren = (familyId: string) =>
  queryClient.invalidateQueries({ queryKey: familyKey(familyId, 'children') });
