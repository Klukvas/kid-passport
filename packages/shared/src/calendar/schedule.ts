import { addToDate, todayIn, type PlainDateString } from '../time/index.js';
import {
  type Calendar,
  type CalendarAge,
  type CalendarCountry,
  type CalendarRow,
  type CalendarVariant,
  type RecommendedRow,
} from './schema.js';

export const COUNTRY_TIME_ZONES: Record<CalendarCountry, string> = {
  UA: 'Europe/Kyiv',
  PL: 'Europe/Warsaw',
};

/** How long an item with an exact age counts as current (plan T2). */
export const EXACT_AGE_DAYS = 30;

/** Month and year arithmetic clamps to the end of a shorter month. */
export function dateAtAge(birthDate: PlainDateString, age: CalendarAge): PlainDateString {
  return addToDate(birthDate, 'weeks' in age ? { days: age.weeks * 7 } : age);
}

const byValidFrom = (calendars: readonly Calendar[], country: CalendarCountry) =>
  calendars
    .filter((c) => c.country === country)
    .sort((a, b) => a.validFrom.localeCompare(b.validFrom));

/** The version in force today in the country. */
export function currentCalendar(
  calendars: readonly Calendar[],
  country: CalendarCountry,
  now: Date,
): Calendar | undefined {
  const versions = byValidFrom(calendars, country);
  const today = todayIn(COUNTRY_TIME_ZONES[country], now);
  return versions.filter((c) => c.validFrom <= today).at(-1) ?? versions[0];
}

export interface ScheduleChild {
  birthDate: PlainDateString;
  country: CalendarCountry;
  /** Null means "base". */
  variant: CalendarVariant | null;
  /** Set only to keep the child from versions newer than this one. */
  version?: string | null;
  sex: 'FEMALE' | 'MALE' | null;
}

export type ItemKind = 'VACCINATION' | 'CHECKUP';

export interface ScheduleItem {
  key: string;
  kind: ItemKind;
  disease: string;
  dose: number | null;
  booster: number | null;
  /** First day of the window; null when the calendar gives no age. */
  from: PlainDateString | null;
  /** First day after the window; null for an exact age. */
  until: PlainDateString | null;
  /** The item is for one sex and the child's is not given. */
  sexUnspecified: boolean;
  note: CalendarRow['note'];
  remind: boolean;
  needsConfirmation: CalendarRow['needsConfirmation'];
  calendarId: string;
}

const inVariant = (row: CalendarRow, variant: CalendarVariant) =>
  !row.variants || row.variants.includes(variant);

/**
 * Items of the child's calendar, the version chosen per item by the date of the event: a newer
 * version applies when either it or the older one puts the start of the window into its period,
 * and never from a day before it is in force.
 * A variant that a newer version no longer lists stays on the last version that has it.
 */
export function childSchedule(
  calendars: readonly Calendar[],
  child: ScheduleChild,
): ScheduleItem[] {
  const variant = child.country === 'PL' ? (child.variant ?? 'base') : 'base';
  const all = byValidFrom(calendars, child.country).filter((c) => c.variants.includes(variant));
  const pinned = all.findIndex((c) => c.id === child.version);
  const versions = pinned >= 0 ? all.slice(0, pinned + 1) : all;
  const items = new Map<string, ScheduleItem>();
  for (const calendar of versions) {
    const rows = [
      ...calendar.doses.map((row) => ({ row, kind: 'VACCINATION' as const })),
      ...calendar.checkups.map((row) => ({ row, kind: 'CHECKUP' as const })),
    ];
    for (const { row, kind } of rows) {
      if (!inVariant(row, variant)) continue;
      if (row.sex && child.sex && row.sex !== child.sex) continue;
      const from = row.from && dateAtAge(child.birthDate, row.from);
      const older = items.get(row.key);
      const applies =
        !older ||
        (from !== null && from >= calendar.validFrom) ||
        (older.from !== null && older.from >= calendar.validFrom);
      if (!applies) continue;
      items.set(row.key, {
        key: row.key,
        kind,
        disease: row.disease,
        dose: row.dose,
        booster: row.booster,
        from: older && from && from < calendar.validFrom ? calendar.validFrom : from,
        until: row.to && dateAtAge(child.birthDate, row.to),
        sexUnspecified: row.sex !== null && child.sex === null,
        note: row.note,
        remind: row.remind,
        needsConfirmation: row.needsConfirmation,
        calendarId: calendar.id,
      });
    }
  }
  return [...items.values()].sort(
    (a, b) =>
      (a.from ?? '9999').localeCompare(b.from ?? '9999') || a.key.localeCompare(b.key, 'en'),
  );
}

/** Recommended vaccines carry an age at most, never a computed date. */
export function recommendedFor(
  calendars: readonly Calendar[],
  country: CalendarCountry,
  now: Date,
): RecommendedRow[] {
  return currentCalendar(calendars, country, now)?.recommended ?? [];
}

/** `earlier`: the age for it has passed and there is no mark. Deliberately no judgement. */
export const DOSE_STATES = ['done', 'upcoming', 'current', 'earlier', 'undated'] as const;
export type DoseState = (typeof DOSE_STATES)[number];

/** First day after the period in which the item is current. */
export function windowEnd(item: {
  from: PlainDateString;
  until: PlainDateString | null;
}): PlainDateString {
  return item.until ?? addToDate(item.from, { days: EXACT_AGE_DAYS });
}

export function doseState(
  item: { from: PlainDateString | null; until: PlainDateString | null },
  today: PlainDateString,
  done: boolean,
): DoseState {
  if (done) return 'done';
  if (!item.from) return 'undated';
  if (today < item.from) return 'upcoming';
  return today < windowEnd({ from: item.from, until: item.until }) ? 'current' : 'earlier';
}
