import {
  addToDate,
  EXACT_AGE_DAYS,
  type CalendarItem,
  type PlainDateString,
  type Vaccinations,
} from '@kp/shared';

export type ItemGroups = Record<CalendarItem['state'], CalendarItem[]>;

/** The order of the server is by window; what is done reads better newest first. */
export function groupItems(items: readonly CalendarItem[]): ItemGroups {
  const groups: ItemGroups = { current: [], upcoming: [], earlier: [], done: [], undated: [] };
  for (const item of items) groups[item.state].push(item);
  groups.earlier.reverse();
  groups.done.reverse();
  return groups;
}

/** What "everything up to today" may cover: items whose window has opened and have no mark. */
export const reviewable = (items: readonly CalendarItem[]) =>
  items.filter((item) => item.state === 'current' || item.state === 'earlier');

/**
 * Ticked when the review opens: only windows that have passed. A window still open may well be
 * ahead of the child, and a wrong mark would silence its reminder.
 */
export const tickedAtStart = (items: readonly CalendarItem[]) =>
  items.filter((item) => item.state === 'earlier').map((item) => item.doseKey);

/** First day after the period of an item; an exact age stays current for a month. */
export const itemEnd = (item: { from: PlainDateString; to: PlainDateString | null }) =>
  item.to ? addToDate(item.to, { days: 1 }) : addToDate(item.from, { days: EXACT_AGE_DAYS });

export const hasSexNote = (view: Vaccinations) => view.items.some((item) => item.sexUnspecified);
