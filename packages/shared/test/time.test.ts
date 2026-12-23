import { describe, expect, it } from 'vitest';
import {
  addToDate,
  adultOn,
  ageOn,
  isLocalTime,
  isPlainDate,
  isTimeZone,
  localToInstant,
  todayIn,
} from '../src/index.js';

describe('dates and ages', () => {
  it('clamps months to the end of a shorter month', () => {
    expect(addToDate('2026-08-31', { months: 6 })).toBe('2027-02-28');
    expect(addToDate('2027-08-31', { months: 6 })).toBe('2028-02-29');
    expect(ageOn('2026-08-31', '2027-02-27')).toEqual({ years: 0, months: 5 });
    expect(ageOn('2026-08-31', '2027-02-28')).toEqual({ years: 0, months: 6 });
  });

  it('handles leap day births', () => {
    expect(adultOn('2008-02-29')).toBe('2026-02-28');
    expect(ageOn('2024-02-29', '2025-02-27')).toEqual({ years: 0, months: 11 });
    expect(ageOn('2024-02-29', '2025-02-28')).toEqual({ years: 1, months: 0 });
  });

  it('counts whole months and never goes negative', () => {
    expect(ageOn('2020-05-15', '2026-05-14')).toEqual({ years: 5, months: 11 });
    expect(ageOn('2020-05-15', '2026-05-15')).toEqual({ years: 6, months: 0 });
    expect(ageOn('2026-05-15', '2026-01-01')).toEqual({ years: 0, months: 0 });
  });

  it('validates input', () => {
    expect(isPlainDate('2028-02-29')).toBe(true);
    expect(isPlainDate('2026-02-29')).toBe(false);
    expect(isPlainDate('2026-2-1')).toBe(false);
    expect(isLocalTime('23:59')).toBe(true);
    expect(isLocalTime('24:00')).toBe(false);
    expect(isTimeZone('Europe/Kyiv')).toBe(true);
    expect(isTimeZone('Europe/Nowhere')).toBe(false);
    expect(isTimeZone('UTC')).toBe(true);
    expect(isTimeZone('+02:00')).toBe(false);
    expect(isTimeZone('2026-01-01T00:00[Europe/Kyiv]')).toBe(false);
    for (const legacy of ['PST', 'CST', 'BST', 'JST']) {
      // Whatever passes must also work in the arithmetic.
      expect(isTimeZone(legacy)).toBe(false);
    }
  });
});

describe('local time to instant', () => {
  const at = (date: string, time: string, zone: string) =>
    localToInstant(date, time, zone).toISOString();

  it('uses the offset of the date', () => {
    expect(at('2026-01-10', '09:00', 'Europe/Warsaw')).toBe('2026-01-10T08:00:00.000Z');
    expect(at('2026-07-10', '09:00', 'Europe/Warsaw')).toBe('2026-07-10T07:00:00.000Z');
  });

  it('moves a skipped time forward', () => {
    // Kyiv jumps from 03:00 to 04:00 on 29 March 2026.
    expect(at('2026-03-29', '03:30', 'Europe/Kyiv')).toBe('2026-03-29T01:30:00.000Z');
  });

  it('takes the first of a repeated time', () => {
    // Kyiv repeats 03:00-04:00 on 25 October 2026.
    expect(at('2026-10-25', '03:30', 'Europe/Kyiv')).toBe('2026-10-25T00:30:00.000Z');
  });

  it('knows the date on each side of midnight', () => {
    const newYearEve = new Date('2026-12-31T22:30:00Z');
    expect(todayIn('Europe/Kyiv', newYearEve)).toBe('2027-01-01');
    expect(todayIn('Europe/Warsaw', newYearEve)).toBe('2026-12-31');
  });
});
