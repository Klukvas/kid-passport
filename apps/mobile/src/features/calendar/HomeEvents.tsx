import { addToDate } from '@kp/shared';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect } from 'react';
import { AppState } from 'react-native';
import { useText } from '../../core/i18n/useText';
import { type FamilyContext } from '../../core/slots/types';
import { Button } from '../../ui/Button';
import { SectionHeader } from '../../ui/SectionHeader';
import { deviceToday } from '../child/data';
import { planReminders } from '../reminders/local';
import { NotificationTaps } from '../reminders/NotificationTaps';
import { useFamilyEvents } from './data';
import { EventTicket, eventKey } from './EventTicket';

/** On home only what is open now or starts soon; the rest is in the calendar. */
const SOON_DAYS = 60;
const AT_MOST = 3;

/** Home is mounted whenever a family is shown, so what must run then lives here too. */
export function HomeEvents({ familyId, role }: FamilyContext) {
  // Visits saved on another screen change what is to be reminded.
  useFocusEffect(
    useCallback(() => {
      void planReminders(familyId);
    }, [familyId]),
  );
  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void planReminders(familyId);
    });
    return () => listener.remove();
  }, [familyId]);
  return (
    <>
      <NotificationTaps />
      {role === 'PARENT' ? <Soon familyId={familyId} /> : null}
    </>
  );
}

function Soon({ familyId }: { familyId: string }) {
  const { t } = useText();
  const router = useRouter();
  const { events, doctors } = useFamilyEvents(familyId, true);
  const limit = addToDate(deviceToday(), { days: SOON_DAYS });
  // Visits are listed by the screen itself.
  const soon = events
    .filter((event) => event.type === 'calendar' && event.date <= limit)
    .slice(0, AT_MOST);
  if (soon.length === 0) return null;
  return (
    <>
      <SectionHeader title={t('calendar:homeTitle')} />
      {soon.map((event) => (
        <EventTicket key={eventKey(event)} event={event} doctors={doctors} />
      ))}
      <Button label={t('calendar:all')} variant="ghost" onPress={() => router.push('/calendar')} />
    </>
  );
}
