import { visitListSchema, visitSchema, type Visit } from '@kp/shared';
import { useQuery } from '@tanstack/react-query';
import { familyKey } from '../../core/access/persist';
import { api, queryClient } from '../../core/services';
import { childPath, deviceToday } from '../child/data';

const fetchVisits = async (familyId: string, childId: string): Promise<Visit[]> =>
  (await api.request(`${childPath(familyId, childId)}/visits`, { schema: visitListSchema })).visits;

export const useVisits = (familyId: string, childId: string, enabled = true) =>
  useQuery({
    queryKey: familyKey(familyId, 'visits', childId),
    queryFn: () => fetchVisits(familyId, childId),
    enabled: enabled && Boolean(familyId),
  });

/** A date to come. Nothing medical: this is the only part of visits that reaches the disk. */
export interface Upcoming {
  visitId: string;
  date: string;
  time: string | null;
  doctorId: string | null;
}

/** A visit entered for today has usually just happened; a next visit today is still ahead. */
export function upcomingOf(visits: readonly Visit[], today: string): Upcoming[] {
  return visits
    .flatMap(({ id: visitId, doctorId, visitOn, visitTime, nextVisitOn, nextVisitTime }) => [
      ...(visitOn > today ? [{ visitId, date: visitOn, time: visitTime, doctorId }] : []),
      ...(nextVisitOn && nextVisitOn >= today
        ? [{ visitId, date: nextVisitOn, time: nextVisitTime, doctorId }]
        : []),
    ])
    .sort((a, b) => `${a.date} ${a.time ?? ''}`.localeCompare(`${b.date} ${b.time ?? ''}`));
}

export const upcomingQuery = (familyId: string, childId: string) => ({
  queryKey: familyKey(familyId, 'upcoming', childId),
  queryFn: async () => upcomingOf(await fetchVisits(familyId, childId), deviceToday()),
});

async function refresh(familyId: string, childId: string): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: familyKey(familyId, 'visits', childId) });
  await queryClient.invalidateQueries({ queryKey: familyKey(familyId, 'upcoming', childId) });
}

export async function saveVisit(
  familyId: string,
  childId: string,
  body: object,
  itemId?: string,
): Promise<void> {
  const base = `${childPath(familyId, childId)}/visits`;
  await api.request(itemId ? `${base}/${itemId}` : base, {
    method: itemId ? 'PATCH' : 'POST',
    body,
    schema: visitSchema,
  });
  await refresh(familyId, childId);
}

export async function deleteVisit(familyId: string, childId: string, itemId: string) {
  await api.request(`${childPath(familyId, childId)}/visits/${itemId}`, { method: 'DELETE' });
  await refresh(familyId, childId);
}
