import { type Doctor } from '@kp/shared';
import { useRouter } from 'expo-router';
import { formatDate } from '../../core/i18n/format';
import { useText } from '../../core/i18n/useText';
import { Ticket } from '../../ui/Ticket';
import { useItemText } from '../vaccinations/text';
import { type FamilyEvent } from './data';
import { eventKind } from './model';

/** One coming event, saying whose it is and, for the calendar, what and until when. */
export function EventTicket({
  event,
  doctors,
}: {
  event: FamilyEvent;
  doctors: readonly Doctor[] | undefined;
}) {
  const { t } = useText();
  const router = useRouter();
  const text = useItemText();
  const open = (section: 'visits' | 'vaccinations') =>
    router.push(`/child/${event.childId}/${section}`);

  if (event.type === 'visit') {
    const { time, doctorId } = event.visit;
    const lines = [time, doctors?.find((doctor) => doctor.id === doctorId)?.name].filter(Boolean);
    return (
      <Ticket
        date={event.date}
        title={t('visits:ticket', { name: event.childName })}
        subtitle={[formatDate(event.date), ...lines].join(' · ')}
        onPress={() => open('visits')}
      />
    );
  }
  const { items, to, date } = event.event;
  const when = event.current
    ? to
      ? t('calendar:until', { date: formatDate(to) })
      : t('vaccinations:fromDate', { from: formatDate(date) })
    : to && to !== date
      ? t('calendar:period', { period: text.period({ from: date, to }) ?? '' })
      : formatDate(date);
  return (
    <Ticket
      date={date}
      title={t('calendar:ticket', {
        what: t(`calendar:${eventKind(items)}`),
        name: event.childName,
      })}
      subtitle={[...items.map(text.name), when].join('\n')}
      onPress={() => open('vaccinations')}
    />
  );
}

export const eventKey = (event: FamilyEvent) =>
  event.type === 'visit'
    ? `visit-${event.visit.visitId}-${event.date}`
    : `calendar-${event.childId}-${event.date}`;
