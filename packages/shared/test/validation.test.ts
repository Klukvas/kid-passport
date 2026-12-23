import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  putNotesSchema,
  FIELD_ERROR_CODES,
  childCalendarSchema,
  childResponseSchemaFor,
  createChildSchemaFor,
  createDoctorSchema,
  createFamilySchemaFor,
  createVisitSchema,
  emergencyCardSchemaFor,
  isTimeZone,
  plainDateSchema,
  publicEmergencyCardSchema,
  toFieldErrors,
  updateChildSchemaFor,
  updateVisitSchema,
  visitMomentsSchema,
} from '../src/index.js';

const id = '7f3c2a10-1111-4222-8333-944445555666';
const today = '2026-06-01';

const summary = {
  id,
  firstName: 'Марійка',
  hasPhoto: false,
  age: { years: 3, months: 2 },
  status: 'ACTIVE',
  writable: true,
};
const detail = {
  ...summary,
  lastName: 'Коваль',
  birthDate: '2023-04-01',
  sex: null,
  calendarCountry: 'UA',
  calendarVariant: null,
  bloodGroup: 'A+',
  notes: null,
};
const reducedCard = {
  view: 'reduced',
  childId: id,
  firstName: 'Марійка',
  hasPhoto: false,
  allergies: [],
  contacts: [],
  updatedAt: '2026-06-01T10:00:00Z',
};
const fullCard = { ...reducedCard, view: 'full', medications: [], bloodGroup: null };

describe('role response schemas', () => {
  it.each(['RELATIVE', 'NANNY'] as const)('give %s no parent-only child fields', (role) => {
    const schema = childResponseSchemaFor(role);
    expect(schema.safeParse(summary).success).toBe(true);
    expect(schema.safeParse(detail).success).toBe(false);
    for (const key of ['lastName', 'birthDate', 'bloodGroup', 'notes'] as const) {
      expect(schema.safeParse({ ...summary, [key]: detail[key] }).success, key).toBe(false);
    }
  });

  it('give parents the detail shape', () => {
    expect(childResponseSchemaFor('PARENT').safeParse(detail).success).toBe(true);
  });

  it('keep medications and blood group off the relative emergency card', () => {
    const relative = emergencyCardSchemaFor('RELATIVE');
    expect(relative.safeParse(reducedCard).success).toBe(true);
    expect(relative.safeParse(fullCard).success).toBe(false);
    expect(relative.safeParse({ ...reducedCard, bloodGroup: 'A+' }).success).toBe(false);
    for (const role of ['PARENT', 'NANNY'] as const) {
      expect(emergencyCardSchemaFor(role).safeParse(fullCard).success).toBe(true);
    }
  });

  it('allow only the listed fields on the public card', () => {
    const card = {
      firstName: 'Марійка',
      allergies: [],
      medications: [],
      bloodGroup: null,
      contacts: [],
      expiresAt: '2026-07-01T00:00:00Z',
    };
    expect(publicEmergencyCardSchema.safeParse(card).success).toBe(true);
    for (const key of ['lastName', 'birthDate', 'childId', 'notes']) {
      expect(publicEmergencyCardSchema.safeParse({ ...card, [key]: 'x' }).success).toBe(false);
    }
  });
});

describe('dates, phones and time zones', () => {
  it('limits plain dates to 1900-2100', () => {
    expect(
      ['1899-12-31', '1900-01-01', '2100-12-31', '2101-01-01'].map(
        (date) => plainDateSchema.safeParse(date).success,
      ),
    ).toEqual([false, true, true, false]);
  });

  it('checks the birth date against today', () => {
    const codes = (birthDate: string) => {
      const result = createChildSchemaFor(today).safeParse({ firstName: 'A', birthDate });
      return result.success ? [] : toFieldErrors(result.error).map((e) => e.code);
    };
    expect(codes(today)).toEqual([]);
    expect(codes('2008-06-02')).toEqual([]);
    expect(codes('2008-06-01')).toEqual(['invalid_date']);
    expect(codes('2026-06-02')).toEqual(['date_in_future']);
    expect(codes('2026-02-30')).toEqual(['invalid_date']);
  });

  it('checks the birth date on PATCH and family creation only when sent', () => {
    expect(updateChildSchemaFor(today).safeParse({ firstName: 'A' }).success).toBe(true);
    expect(updateChildSchemaFor(today).safeParse({ birthDate: '2027-01-01' }).success).toBe(false);
    const child = { firstName: 'A', birthDate: '2027-01-01' };
    expect(createFamilySchemaFor(today).safeParse({ child }).success).toBe(false);
  });

  it('accepts variants for Poland only', () => {
    const ok = (calendarCountry: string | null, calendarVariant: string | null) =>
      childCalendarSchema.safeParse({ calendarCountry, calendarVariant }).success;
    expect([ok('PL', '6w1'), ok('UA', null), ok('UA', '6w1'), ok(null, 'base')]).toEqual([
      true,
      true,
      false,
      false,
    ]);
    const child = { firstName: 'A', birthDate: today, calendarCountry: 'UA' };
    const create = createChildSchemaFor(today);
    expect(create.safeParse({ ...child, calendarVariant: '5w1' }).success).toBe(false);
  });

  it('validates phone numbers', () => {
    const ok = (phone: string) => createDoctorSchema.safeParse({ name: 'A', phone }).success;
    expect(['+380 (44) 123-45-67', '044.123.45.67', '112'].map(ok)).toEqual([true, true, true]);
    expect(['( ) -', '12', '123\n456', '123\t456', 'abc123'].map(ok)).toEqual(Array(5).fill(false));
  });

  it('rejects offsets and date-time strings as time zones', () => {
    expect(isTimeZone('Europe/Warsaw')).toBe(true);
    for (const value of [
      '+01:00',
      '2026-01-01T00:00[Europe/Kyiv]',
      '2021-08-19T17:30-07:00',
      '2020-01-01T00:00Z',
    ]) {
      expect(isTimeZone(value), value).toBe(false);
    }
  });
});

describe('visit rules', () => {
  const codes = (visit: object) => {
    const result = createVisitSchema.safeParse({ visitOn: '2026-05-10', ...visit });
    return result.success ? [] : toFieldErrors(result.error);
  };

  it('orders the next visit after the visit', () => {
    expect(codes({ nextVisitOn: '2026-05-10' })).toEqual([]);
    expect(codes({ nextVisitOn: '2026-05-09' })).toEqual([
      { path: 'nextVisitOn', code: 'invalid_date' },
    ]);
    const sameDay = { visitTime: '10:00', nextVisitOn: '2026-05-10', nextVisitTime: '09:00' };
    expect(codes(sameDay)).toEqual([{ path: 'nextVisitTime', code: 'invalid_time' }]);
  });

  it('requires a date for a time, also on the merged record', () => {
    expect(codes({ nextVisitTime: '09:00' })).toEqual([{ path: 'nextVisitOn', code: 'required' }]);
    expect(updateVisitSchema.safeParse({ nextVisitTime: '09:00' }).success).toBe(true);
    const merged = { id, visitOn: '2026-05-10', nextVisitTime: '09:00' };
    expect(visitMomentsSchema.safeParse(merged).success).toBe(false);
  });

  it('rejects repeated documents', () => {
    expect(codes({ documentIds: [id, id] })).toEqual([{ path: 'documentIds', code: 'invalid' }]);
  });
});

describe('toFieldErrors', () => {
  const schema = z.strictObject({
    text: z.string().max(3),
    kind: z.enum(['a', 'b']),
    id: z.guid('invalid'),
    list: z.array(z.string()).max(1),
    count: z.number().max(1),
  });
  const map = (input: object, pass = true) => {
    const result = schema.safeParse(input);
    return result.success ? [] : toFieldErrors(result.error, pass ? input : undefined);
  };
  const valid = { text: 'a', kind: 'a', id, list: [], count: 0 };

  it('reports missing values as required', () => {
    expect(map({})).toEqual(
      ['text', 'kind', 'id', 'list', 'count'].map((path) => ({ path, code: 'required' })),
    );
    expect(map({ ...valid, text: undefined }, false)).toEqual([{ path: 'text', code: 'required' }]);
  });

  it('maps enum, length, range and unknown key issues', () => {
    const errors = map({ ...valid, text: 'abcd', kind: 'z', list: ['a', 'b'], count: 2, extra: 1 });
    expect(errors).toEqual([
      { path: 'text', code: 'too_long' },
      { path: 'kind', code: 'invalid' },
      { path: 'list', code: 'too_long' },
      { path: 'count', code: 'invalid' },
      { path: 'extra', code: 'invalid' },
    ]);
    for (const { code } of errors) expect(FIELD_ERROR_CODES).toContain(code);
  });
});

describe('control characters', () => {
  it('refuses line breaks in names but keeps them in notes', () => {
    expect(createDoctorSchema.safeParse({ name: 'Anna\nNowak' }).success).toBe(false);
    expect(createDoctorSchema.safeParse({ name: 'Anna Nowak' }).success).toBe(true);
    expect(putNotesSchema.parse({ notes: 'one\ntwo' })).toEqual({ notes: 'one\ntwo' });
    expect(putNotesSchema.safeParse({ notes: 'a\u0000b' }).success).toBe(false);
  });
});
