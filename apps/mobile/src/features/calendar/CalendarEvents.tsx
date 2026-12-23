import { brand } from '@kp/config';
import { useFocusEffect, useRouter } from 'expo-router';
import { CalendarDays, Syringe } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { formatDate } from '../../core/i18n/format';
import { useText } from '../../core/i18n/useText';
import { queryClient } from '../../core/services';
import { type FamilyContext } from '../../core/slots/types';
import { familyKey } from '../../core/access/persist';
import { EmptyState } from '../../ui/EmptyState';
import { ListGroup, ListRow } from '../../ui/ListRow';
import { SectionHeader } from '../../ui/SectionHeader';
import { Segmented } from '../../ui/Segmented';
import { isDetail } from '../child/data';
import { Gate, Note } from '../child/ui';
import { PushPrompt } from '../reminders/PushPrompt';
import { useFamilyEvents, type FamilyEvent } from './data';
import { EventTicket, eventKey } from './EventTicket';

const ALL = 'ALL';

export function CalendarEvents({ familyId, role }: FamilyContext) {
  const { t } = useText();
  // A nanny has this tab for the schedule of activities; visits and health are not hers.
  if (role !== 'PARENT') {
    return (
      <EmptyState icon={CalendarDays} title={t('calendar:guest')} text={t('calendar:guestText')} />
    );
  }
  return <ParentEvents familyId={familyId} />;
}

function ParentEvents({ familyId }: { familyId: string }) {
  const { t } = useText();
  const router = useRouter();
  const { list, events, doctors, queries } = useFamilyEvents(familyId, true);
  const [filter, setFilter] = useState(ALL);
  // The tab stays mounted: what has aged is asked again when the person comes back to it.
  useFocusEffect(
    useCallback(() => {
      void queryClient.refetchQueries(
        { queryKey: familyKey(familyId, 'upcoming'), type: 'active', stale: true },
        { cancelRefetch: false },
      );
    }, [familyId]),
  );
  const chosen = list.some((child) => child.id === filter) ? filter : ALL;
  const shown = events.filter((event) => chosen === ALL || event.childId === chosen);
  const unchosen = list.filter(
    (child) => isDetail(child) && !child.calendarCountry && (chosen === ALL || child.id === chosen),
  );

  return (
    <Gate queries={queries}>
      {() => (
        <>
          {list.length > 1 ? (
            <Segmented
              label={t('calendar:filter')}
              value={chosen}
              onChange={setFilter}
              options={[
                { value: ALL, label: t('calendar:allChildren') },
                ...list.map((child) => ({ value: child.id, label: child.firstName })),
              ]}
            />
          ) : null}
          {shown.length > 0 ? <PushPrompt familyId={familyId} /> : null}
          {unchosen.length > 0 ? (
            <ListGroup>
              {unchosen.map((child) => (
                <ListRow
                  key={child.id}
                  icon={Syringe}
                  title={t('calendar:noCalendar', { name: child.firstName })}
                  onPress={() => router.push(`/child/${child.id}/vaccinations`)}
                />
              ))}
            </ListGroup>
          ) : null}
          {shown.length === 0 ? (
            <EmptyState
              icon={CalendarDays}
              title={t('calendar:empty')}
              text={t('calendar:emptyText')}
            />
          ) : (
            <>
              {grouped(shown, t('calendar:now')).map(([title, group]) => [
                <SectionHeader key={title} title={title} />,
                ...group.map((event) => (
                  <EventTicket key={eventKey(event)} event={event} doctors={doctors} />
                )),
              ])}
              <Note>{t('calendar:horizon')}</Note>
              <Note>{t('disclaimer', { brand: brand.name })}</Note>
            </>
          )}
        </>
      )}
    </Gate>
  );
}

/** Open windows first, then month by month. */
function grouped(events: readonly FamilyEvent[], now: string): [string, FamilyEvent[]][] {
  const groups = new Map<string, FamilyEvent[]>();
  const current = (event: FamilyEvent) => event.type === 'calendar' && event.current;
  for (const event of [...events.filter(current), ...events.filter((e) => !current(e))]) {
    const title = current(event) ? now : month(event.date);
    groups.set(title, [...(groups.get(title) ?? []), event]);
  }
  return [...groups];
}

/** Without a day, so that languages use the standalone name of the month. */
function month(date: string): string {
  const name = formatDate(date, { month: 'long', year: 'numeric' });
  return name.charAt(0).toLocaleUpperCase() + name.slice(1);
}
