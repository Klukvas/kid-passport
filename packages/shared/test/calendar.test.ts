import { describe, expect, it } from 'vitest';
import pl2026 from '../../../config/calendars/PL-PSO-2026.json' with { type: 'json' };
import pl2027 from '../../../config/calendars/PL-PSO-2027.json' with { type: 'json' };
import ua2026 from '../../../config/calendars/UA-2026-01-01.json' with { type: 'json' };
import {
  calendarSchema,
  childSchedule,
  currentCalendar,
  dateAtAge,
  doseState,
  parseCalendars,
  recommendedFor,
  todayIn,
  type Calendar,
  type CalendarAge,
  type CalendarRow,
  type CalendarVariant,
  type ScheduleChild,
} from '../src/index.js';

const calendars = parseCalendars([ua2026, pl2026, pl2027]);
const [ua, p26, p27] = calendars as [Calendar, Calendar, Calendar];

/** "6w-2m": weeks, months, years, days; no dash for an exact age; "?" when none is given. */
const age = (a: CalendarAge) =>
  'days' in a
    ? `${a.days}d`
    : 'weeks' in a
      ? `${a.weeks}w`
      : 'months' in a
        ? `${a.months}m`
        : `${a.years}y`;
const window = (r: CalendarRow) => (r.from ? `${age(r.from)}${r.to ? `-${age(r.to)}` : ''}` : '?');
const table = (calendar: Calendar, variant: CalendarVariant, rows = calendar.doses) =>
  Object.fromEntries(
    rows.filter((r) => !r.variants || r.variants.includes(variant)).map((r) => [r.key, window(r)]),
  );
const expected = (country: string, text: string) =>
  Object.fromEntries(
    text
      .trim()
      .split(/\s*[,\n]\s*/)
      .filter(Boolean)
      .map((entry) => {
        const [key, value] = entry.split(' ') as [string, string];
        return [`${country}-${key}`, value];
      }),
  );

// Transcribed from FACTS B3, not from the data files.
const UA = `
BCG-1 1d
HEPB-1 2m, HEPB-2 4m, HEPB-3 6m, HEPB-4 18m
DTP-1 2m, DTP-2 4m, DTP-3 6m, DTP-4 18m
DT-6Y 6y, TD-16Y 16y
IPV-1 2m, IPV-2 4m, IPV-3 6m, IPV-4 18m, IPV-5 6y
HIB-1 2m, HIB-2 4m, HIB-3 6m, HIB-4 18m
MMR-1 12m, MMR-2 4y
HPV-1 12y-14y`;
const PL_FROM_6 = 'DTAP-B1 5y-6y, IPV-B1 5y-6y, MMR-2 5y-6y, TDAP-B2 13y-14y, TD-B3 18y-19y';
const PL_COMMON = 'PCV-1 6w-2m, PCV-3 12m-15m, MMR-1 12m-15m';
const PL27_BASE = `
BCG-1 0d, HBV-1 0d, HBV-2 6w-2m, HBV-3 6m-7m
RV-1 6w-2m, RV-2 3m-4m, RV-3 4m-6m
DTP-1 6w-2m, DTP-2 12w-4m, DTP-3 5m-6m, DTP-4 15m-18m
HIB-1 6w-2m, HIB-2 12w-4m, HIB-3 5m-6m, HIB-4 15m-18m
PCV-2 12w-4m, ${PL_COMMON}
IPV-1 12w-4m, IPV-2 5m-6m, IPV-3 15m-18m
${PL_FROM_6}`;
const PL27_5W1 = `
BCG-1 0d, HBV-1 0d, HBV-2 6w-2m, HBV-3 5m-7m
COMBO-1 6w-2m, COMBO-2 12w-4m, COMBO-3 5m-7m, COMBO-4 15m-18m
RV-1 6w-2m, RV-2 3m-4m, RV-3 4m-6m
PCV-2 12w-4m, ${PL_COMMON}
${PL_FROM_6}`;
const PL27_6W1 = `
BCG-1 0d, HBV-1 0d
COMBO-1 6w-2m, COMBO-2 12w-4m, COMBO-3 4m-6m, COMBO-4 15m-18m
RV-1 6w-2m, RV-2 2m-3m, RV-3 3m-4m
PCV-2 12w-4m, ${PL_COMMON}
${PL_FROM_6}`;
/** 2026: within 24 hours, and 14 weeks instead of 12 for the second doses. */
const in2026 = (text: string) =>
  text
    .replace('BCG-1 0d, HBV-1 0d', 'BCG-1 0d-2d, HBV-1 0d-2d')
    .replace(/(DTP-2|HIB-2|PCV-2|COMBO-2) 12w/g, '$1 14w');
const PL26_2P1 = `
BCG-1 0d-2d, HBV-1 0d-2d
COMBO-1 6w-2m, COMBO-2 14w-4m, COMBO-3 11m-12m
RV-1 6w-2m, RV-2 2m-3m, RV-3 3m-4m
PCV-1 6w-2m, PCV-2 14w-4m, PCV-3 15m-18m, MMR-1 12m-15m
${PL_FROM_6}`;

describe('data files', () => {
  it('pass the schema and name their source, version and validity', () => {
    expect(calendars.map((c) => [c.id, c.validFrom, c.validTo])).toEqual([
      ['UA-2026-01-01', '2026-01-01', null],
      ['PL-PSO-2026', '2026-01-01', '2026-12-31'],
      ['PL-PSO-2027', '2027-01-01', null],
    ]);
    for (const calendar of calendars) {
      expect(calendar.sources.every((s) => s.url.startsWith('https://'))).toBe(true);
    }
  });

  it('are refused when broken', () => {
    expect(() => calendarSchema.parse({ ...ua2026, extra: 1 })).toThrow();
    const twice = { ...ua2026, doses: [...ua2026.doses, ua2026.doses[0]] };
    expect(() => calendarSchema.parse(twice)).toThrow(/duplicate key/);
    expect(() => parseCalendars([pl2026, { ...pl2027, validFrom: '2026-06-01' }])).toThrow();
  });

  it('match the Ukrainian table', () => {
    expect(table(ua, 'base')).toEqual(expected('UA', UA));
    expect(ua.doses.filter((r) => r.sex).map((r) => [r.key, r.sex])).toEqual([
      ['UA-HPV-1', 'FEMALE'],
    ]);
  });

  it('match the Polish 2027 tables', () => {
    expect(table(p27, 'base')).toEqual(expected('PL', PL27_BASE));
    expect(table(p27, '5w1')).toEqual(expected('PL', PL27_5W1));
    expect(table(p27, '6w1')).toEqual(expected('PL', PL27_6W1));
    expect(p27.variants).toEqual(['base', '5w1', '6w1']);
  });

  it('match the Polish 2026 tables', () => {
    expect(table(p26, 'base')).toEqual(expected('PL', in2026(PL27_BASE)));
    expect(table(p26, '5w1')).toEqual(expected('PL', in2026(PL27_5W1)));
    expect(table(p26, '6w1')).toEqual(expected('PL', in2026(PL27_6W1)));
    expect(table(p26, '6w1-2p1')).toEqual(expected('PL', PL26_2P1));
  });

  it('match the check-ups', () => {
    const years = Array.from({ length: 16 }, (_, i) => `CHK-${i + 2}Y ${i + 2}y`).join(', ');
    expect(table(ua, 'base', ua.checkups)).toEqual(
      expected(
        'UA',
        `CHK-2M 2m, CHK-4M 4m, CHK-6M 6m, CHK-9M 9m, CHK-12M 12m, CHK-18M 18m, ${years}
         DENT-5Y 5y, DENT-10Y 10y, DENT-14Y 14y`,
      ),
    );
    const bilans = expected(
      'PL',
      `BIL-PATRONAZ 0d-4w, BIL-2-6M 1m-6m, BIL-9M 9m, BIL-12M 12m, BIL-2Y 2y, BIL-4Y 4y
       BIL-5Y 5y, BIL-PRE 6y, BIL-K3 9y, BIL-G1 13y, BIL-PP1 ?, BIL-PPL ?`,
    );
    expect(table(p26, 'base', p26.checkups)).toEqual(bilans);
    expect(table(p27, 'base', p27.checkups)).toEqual(bilans);
  });

  it('mark exactly what is not confirmed', () => {
    const marked = calendars.flatMap((c) =>
      [...c.doses, ...c.checkups, ...c.recommended]
        .filter((r) => r.needsConfirmation)
        .map((r) => `${c.id} ${r.key} ${r.needsConfirmation}`),
    );
    const list = (id: string, reason: string, keys: string) =>
      keys.split(' ').map((key) => `${id} ${key} ${reason}`);
    const bilans = (id: string) => [
      ...list(id, 'age_interpreted', 'PL-BIL-9M PL-BIL-12M PL-BIL-PRE PL-BIL-K3'),
      `${id} PL-BIL-G1 school_stage_unmapped`,
    ];
    expect(marked.sort()).toEqual(
      [
        'UA-2026-01-01 UA-BCG-1 age_interpreted',
        'UA-2026-01-01 UA-REC-PERT age_interpreted',
        ...Array.from({ length: 14 }, (_, i) => `UA-2026-01-01 UA-CHK-${i + 4}Y age_interpreted`),
        ...list('PL-PSO-2026', 'age_interpreted', 'PL-BCG-1 PL-HBV-1 PL-COMBO-2'),
        ...list(
          'PL-PSO-2026',
          'age_not_in_source',
          ['FLU', 'COVID', 'MEN', 'VAR', 'HEPA', 'TBE', 'HPV'].map((k) => `PL-REC-${k}`).join(' '),
        ),
        ...bilans('PL-PSO-2026'),
        'PL-PSO-2027 PL-REC-MEN age_interpreted',
        ...bilans('PL-PSO-2027'),
      ].sort(),
    );
  });

  it('give no date and no reminder where the source gives no age', () => {
    for (const calendar of calendars) {
      for (const row of [...calendar.doses, ...calendar.checkups]) {
        if (row.needsConfirmation !== 'age_not_in_source') continue;
        expect(row).toMatchObject({ from: null, to: null, remind: false, quote: null });
      }
      for (const row of calendar.recommended) {
        if (row.needsConfirmation === 'age_not_in_source') expect(row.fromAge).toBeNull();
      }
    }
    expect(doseState({ from: null, until: null }, '2027-01-01', false)).toBe('undated');
  });

  it('list recommended vaccines by age only', () => {
    const ages = (c: Calendar) =>
      Object.fromEntries(c.recommended.map((r) => [r.key, r.fromAge ? age(r.fromAge) : '?']));
    expect(ages(ua)).toEqual(
      expected(
        'UA',
        `REC-PCV 6w, REC-ROTA 6w, REC-MEN ?, REC-VAR 9m, REC-FLU 6m, REC-HEPA 12m
         REC-TBE 12m, REC-HPV 9y, REC-PERT 6y`,
      ),
    );
    expect(ages(p26)).toEqual(
      expected(
        'PL',
        'REC-FLU ?, REC-COVID ?, REC-MEN ?, REC-VAR ?, REC-HEPA ?, REC-TBE ?, REC-HPV ?',
      ),
    );
    expect(ages(p27)).toEqual(
      expected(
        'PL',
        'REC-FLU 6m, REC-COVID 6m, REC-MEN 6w, REC-VAR 9m, REC-HEPA ?, REC-TBE ?, REC-HPV 9y',
      ),
    );
  });
});

const child = (birthDate: string, over: Partial<ScheduleChild> = {}): ScheduleChild => ({
  birthDate,
  country: 'PL',
  variant: null,
  sex: null,
  ...over,
});
const find = (c: ScheduleChild, key: string) =>
  childSchedule(calendars, c).find((i) => i.key === key);

describe('dates', () => {
  it('clamp months to the end of a shorter month', () => {
    expect(dateAtAge('2026-08-31', { months: 6 })).toBe('2027-02-28');
    expect(dateAtAge('2027-08-31', { months: 6 })).toBe('2028-02-29');
    expect(find(child('2026-08-31', { country: 'UA' }), 'UA-HEPB-3')!.from).toBe('2027-02-28');
  });

  it('handle a birth on 29 February', () => {
    expect(dateAtAge('2024-02-29', { years: 1 })).toBe('2025-02-28');
    expect(dateAtAge('2024-02-29', { years: 4 })).toBe('2028-02-29');
    expect(find(child('2024-02-29'), 'PL-MMR-2')).toMatchObject({
      from: '2029-02-28',
      until: '2030-02-28',
    });
  });

  it('read "6. rok życia" as the whole year before the sixth birthday', () => {
    const item = find(child('2021-01-01'), 'PL-MMR-2')!;
    expect(item).toMatchObject({ from: '2026-01-01', until: '2027-01-01' });
    expect(doseState(item, '2025-12-31', false)).toBe('upcoming');
    expect(doseState(item, '2026-01-01', false)).toBe('current');
    expect(doseState(item, '2026-12-31', false)).toBe('current');
    expect(doseState(item, '2027-01-01', false)).toBe('earlier');
    expect(doseState(item, '2027-01-01', true)).toBe('done');
  });

  it.each(['Europe/Kyiv', 'Europe/Warsaw'])('change the year at local midnight in %s', (zone) => {
    const offset = zone === 'Europe/Kyiv' ? 2 : 1;
    const midnight = Date.parse('2027-01-01T00:00:00Z') - offset * 3_600_000;
    expect(todayIn(zone, new Date(midnight - 1000))).toBe('2026-12-31');
    expect(todayIn(zone, new Date(midnight))).toBe('2027-01-01');
  });

  it('keep an exact age current for 30 days', () => {
    const item = find(child('2026-01-01', { country: 'UA' }), 'UA-MMR-1')!;
    expect(item).toMatchObject({ from: '2027-01-01', until: null });
    expect(doseState(item, '2027-01-30', false)).toBe('current');
    expect(doseState(item, '2027-01-31', false)).toBe('earlier');
  });
});

describe('versions', () => {
  it('switch on 1 January 2027 in Warsaw', () => {
    const now = (iso: string) => currentCalendar(calendars, 'PL', new Date(iso))!.id;
    expect(now('2026-12-31T22:59:59Z')).toBe('PL-PSO-2026');
    expect(now('2026-12-31T23:00:00Z')).toBe('PL-PSO-2027');
    expect(recommendedFor(calendars, 'PL', new Date('2027-01-02T00:00:00Z'))).toBe(p27.recommended);
  });

  it('are chosen by the date of the event', () => {
    // Born in the autumn of 2026: the second dose falls around the new year.
    expect(find(child('2026-08-01'), 'PL-DTP-2')).toMatchObject({
      calendarId: 'PL-PSO-2026',
      from: '2026-11-07',
    });
    expect(find(child('2026-12-01'), 'PL-DTP-2')).toMatchObject({
      calendarId: 'PL-PSO-2027',
      from: '2027-02-23',
    });
    // 14 weeks fall into 2027, 12 weeks into 2026: the newer version applies once in force.
    expect(find(child('2026-09-28'), 'PL-DTP-2')).toMatchObject({
      calendarId: 'PL-PSO-2027',
      from: '2027-01-01',
    });
    expect(find(child('2026-12-31'), 'PL-BCG-1')!.calendarId).toBe('PL-PSO-2026');
    expect(find(child('2027-01-01'), 'PL-BCG-1')!.calendarId).toBe('PL-PSO-2027');
  });

  it('keep the 2+1 scheme on the last version that plans it', () => {
    const items = childSchedule(calendars, child('2026-10-01', { variant: '6w1-2p1' }));
    expect(new Set(items.map((i) => i.calendarId))).toEqual(new Set(['PL-PSO-2026']));
    expect(items.find((i) => i.key === 'PL-MMR-1')).toMatchObject({
      from: '2027-10-01',
      until: '2028-01-01',
      remind: true,
    });
    expect(items.some((i) => i.key === 'PL-COMBO-4')).toBe(false);
  });

  it('can be pinned', () => {
    const pinned = child('2027-03-01', { version: 'PL-PSO-2026' });
    expect(find(pinned, 'PL-DTP-2')!.calendarId).toBe('PL-PSO-2026');
    // The newest version by name gives the same dates as by default.
    for (const born of ['2026-09-30', '2021-01-01']) {
      expect(childSchedule(calendars, child(born, { version: 'PL-PSO-2027' }))).toEqual(
        childSchedule(calendars, child(born)),
      );
    }
  });

  it('plan HPV in Ukraine for girls and say so when the sex is not given', () => {
    const born = (sex: ScheduleChild['sex']) =>
      find(child('2015-05-05', { country: 'UA', sex }), 'UA-HPV-1');
    expect(born('FEMALE')).toMatchObject({ sexUnspecified: false, from: '2027-05-05' });
    expect(born(null)).toMatchObject({ sexUnspecified: true });
    expect(born('MALE')).toBeUndefined();
  });
});
