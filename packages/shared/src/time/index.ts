import { Temporal } from '@js-temporal/polyfill';

/** Calendar date "YYYY-MM-DD" without a time zone. */
export type PlainDateString = string;

const plainDate = (value: PlainDateString) =>
  Temporal.PlainDate.from(value, { overflow: 'reject' });

export function isPlainDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  try {
    plainDate(value);
    return true;
  } catch {
    return false;
  }
}

export function isLocalTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function isTimeZone(value: string): boolean {
  // Reject bare offsets: reminders need the zone's DST rules.
  if (/^[+-]/.test(value)) return false;
  try {
    // Temporal would also take a whole date-time string and read the zone out of it.
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    // Intl also knows legacy names such as PST that Temporal refuses, and all arithmetic is its.
    Temporal.Instant.fromEpochMilliseconds(0).toZonedDateTimeISO(value);
    return true;
  } catch {
    return false;
  }
}

export function todayIn(timeZone: string, now: Date): PlainDateString {
  return Temporal.Instant.fromEpochMilliseconds(now.getTime())
    .toZonedDateTimeISO(timeZone)
    .toPlainDate()
    .toString();
}

/** Month and year ages clamp to the end of a shorter month (31 Aug + 6 months = end of February). */
export function addToDate(
  date: PlainDateString,
  duration: { years?: number; months?: number; days?: number },
): PlainDateString {
  return plainDate(date).add(duration, { overflow: 'constrain' }).toString();
}

export interface Age {
  years: number;
  months: number;
}

export function ageOn(birthDate: PlainDateString, on: PlainDateString): Age {
  const birth = plainDate(birthDate);
  const day = plainDate(on);
  if (Temporal.PlainDate.compare(day, birth) < 0) return { years: 0, months: 0 };
  let total = (day.year - birth.year) * 12 + (day.month - birth.month);
  // Temporal's `until` does not clamp month ends the way reminders do, so count with `add`.
  if (Temporal.PlainDate.compare(birth.add({ months: total }), day) > 0) total -= 1;
  return { years: Math.floor(total / 12), months: total % 12 };
}

/** A child born on 29 February comes of age on 28 February. */
export function adultOn(birthDate: PlainDateString): PlainDateString {
  return addToDate(birthDate, { years: 18 });
}

/**
 * A local wall-clock moment as an instant. A time skipped by DST moves forward; a repeated time
 * takes its first occurrence.
 */
export function localToInstant(date: PlainDateString, time: string, timeZone: string): Date {
  const zoned = plainDate(date)
    .toPlainDateTime(Temporal.PlainTime.from(time))
    .toZonedDateTime(timeZone, { disambiguation: 'compatible' });
  return new Date(zoned.epochMilliseconds);
}
