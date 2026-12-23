import { useQueries } from '@tanstack/react-query';
import { familyKey } from '../../core/access/persist';
import { deviceToday, useChildren, type Child } from '../child/data';
import { useDoctors } from '../doctors/data';
import { fetchVaccinations } from '../vaccinations/data';
import { upcomingQuery, type Upcoming } from '../visits/data';
import { eventsOf, stillAhead, type CalendarEvent } from './model';

/** Under `upcoming`, so that it is saved for reading without a network and refreshed with it. */
export const eventsQuery = (familyId: string, childId: string) => ({
  queryKey: familyKey(familyId, 'upcoming', childId, 'calendar'),
  queryFn: async (): Promise<CalendarEvent[]> =>
    eventsOf((await fetchVaccinations(familyId, childId)).items, deviceToday()),
});

export type FamilyEvent = { childId: string; childName: string } & (
  | { type: 'visit'; date: string; visit: Upcoming }
  | { type: 'calendar'; date: string; current: boolean; event: CalendarEvent }
);

/** Coming visits, vaccines and check-ups of every child, by date. Parents only. */
export function useFamilyEvents(familyId: string, enabled: boolean) {
  const children = useChildren(enabled ? familyId : undefined);
  const list: Child[] = children.data ?? [];
  const visits = useQueries({
    queries: list.map((child) => ({ ...upcomingQuery(familyId, child.id), enabled })),
  });
  const calendars = useQueries({
    queries: list.map((child) => ({ ...eventsQuery(familyId, child.id), enabled })),
  });
  const doctors = useDoctors(familyId, enabled);
  const today = deviceToday();
  const events: FamilyEvent[] = list.flatMap((child, index) => {
    const of = { childId: child.id, childName: child.firstName };
    return [
      ...(visits[index]?.data ?? [])
        .filter((visit) => visit.date >= today)
        .map((visit) => ({ ...of, type: 'visit' as const, date: visit.date, visit })),
      ...stillAhead(calendars[index]?.data ?? [], today).map((event) => ({
        ...of,
        type: 'calendar' as const,
        date: event.date,
        current: event.date <= today,
        event,
      })),
    ];
  });
  events.sort((a, b) => a.date.localeCompare(b.date) || a.childName.localeCompare(b.childName));
  return {
    children,
    list,
    events,
    doctors: doctors.data,
    queries: [children, ...visits, ...calendars],
  };
}
