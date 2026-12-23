import { addToDate, type CalendarItem, type PlainDateString } from '@kp/shared';
import { itemEnd } from '../vaccinations/model';

/** How far ahead calendar items are shown. */
export const HORIZON_DAYS = 365;

export type EventItem = Pick<
  CalendarItem,
  'doseKey' | 'kind' | 'disease' | 'dose' | 'booster' | 'sexUnspecified'
>;

/**
 * The calendar items of one child that start on one day: vaccines and check-ups together, as one
 * reminder speaks of them. No marks or notes: this is what may stay on the device.
 */
export interface CalendarEvent {
  date: PlainDateString;
  /** Last day of the longest window; null when every item has an exact age. */
  to: PlainDateString | null;
  /** First day after the event is no longer current. */
  end: PlainDateString;
  items: EventItem[];
}

export function eventsOf(items: readonly CalendarItem[], today: PlainDateString): CalendarEvent[] {
  const horizon = addToDate(today, { days: HORIZON_DAYS });
  const byDate = new Map<string, CalendarEvent>();
  for (const item of items) {
    const { from, to, state } = item;
    if (!from || from > horizon || (state !== 'current' && state !== 'upcoming')) continue;
    const end = itemEnd({ from, to });
    const event = byDate.get(from) ?? { date: from, to: null, end, items: [] };
    if (to && (!event.to || to > event.to)) event.to = to;
    if (end > event.end) event.end = end;
    const { doseKey, kind, disease, dose, booster, sexUnspecified } = item;
    event.items.push({ doseKey, kind, disease, dose, booster, sexUnspecified });
    byDate.set(from, event);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function eventKind(items: readonly Pick<EventItem, 'kind'>[]) {
  const checkup = items.some((item) => item.kind === 'CHECKUP');
  const vaccine = items.some((item) => item.kind !== 'CHECKUP');
  return checkup && vaccine ? 'both' : checkup ? 'checkup' : 'vaccination';
}

/** A saved copy may be days old: windows that have closed since are gone. */
export const stillAhead = (events: readonly CalendarEvent[], today: PlainDateString) =>
  events.filter((event) => event.end > today);
