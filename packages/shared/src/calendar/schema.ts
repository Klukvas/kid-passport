import { z } from 'zod';
import { isPlainDate } from '../time/index.js';

export const CALENDAR_COUNTRIES = ['UA', 'PL'] as const;
export const CALENDAR_VARIANTS = ['base', '5w1', '6w1', '6w1-2p1'] as const;
export type CalendarCountry = (typeof CALENDAR_COUNTRIES)[number];
export type CalendarVariant = (typeof CALENDAR_VARIANTS)[number];

/** Remarks of the source document; the dictionary has a text for each. */
export const CALENDAR_NOTES = [
  'until_discharge',
  'within_24_hours',
  'three_dose_scheme_only',
  'depends_on_product',
  'yearly',
  'not_attending_school_preparation',
  'during_vaccination_visits',
  'school_stage',
] as const;
export type CalendarNote = (typeof CALENDAR_NOTES)[number];

/** Why a row still needs confirmation by a medical professional. */
export const CONFIRMATION_REASONS = [
  'age_not_in_source',
  'age_interpreted',
  'school_stage_unmapped',
] as const;
export type ConfirmationReason = (typeof CONFIRMATION_REASONS)[number];

const count = z.number().int().min(0).max(999);
/** Age from the birth date: one unit only, as the documents write it. */
export const ageSchema = z.union([
  z.strictObject({ days: count }),
  z.strictObject({ weeks: count }),
  z.strictObject({ months: count }),
  z.strictObject({ years: count }),
]);
export type CalendarAge = z.infer<typeof ageSchema>;

const date = z.string().refine(isPlainDate, 'invalid_date');
const code = z.string().regex(/^(UA|PL)-[A-Z0-9]+(-[A-Z0-9]+)*$/);

/** Where a row comes from, for the medical review. */
const provenance = {
  section: z.string().min(1),
  /** The wording of the source; null when it gives no age for the row. */
  quote: z.string().min(1).nullable(),
  needsConfirmation: z.enum(CONFIRMATION_REASONS).nullable().default(null),
  /** In English, for the reviewer. */
  confirmReason: z.string().min(1).nullable().default(null),
};

const marked = (r: { needsConfirmation: string | null; confirmReason: string | null }) =>
  (r.needsConfirmation === null) === (r.confirmReason === null);

const row = z.strictObject({
  /** Slot key without the calendar version, so that marks survive a new calendar. */
  key: code,
  disease: z.string().regex(/^[a-zA-Z0-9]+$/),
  /** Null for a booster or a check-up. */
  dose: z.number().int().positive().nullable().default(null),
  booster: z.number().int().positive().nullable().default(null),
  /** Absent: every variant of the calendar. */
  variants: z.array(z.enum(CALENDAR_VARIANTS)).min(1).optional(),
  /** Start of the window; null when the document gives no age. */
  from: ageSchema.nullable(),
  /** End of the window, not included; null for an exact age. */
  to: ageSchema.nullable().default(null),
  sex: z.enum(['FEMALE', 'MALE']).nullable().default(null),
  note: z.enum(CALENDAR_NOTES).nullable().default(null),
  remind: z.boolean().default(true),
  ...provenance,
});
export type CalendarRow = z.infer<typeof row>;

const recommended = z.strictObject({
  key: code,
  disease: z.string().regex(/^[a-zA-Z0-9]+$/),
  fromAge: ageSchema.nullable(),
  note: z.enum(CALENDAR_NOTES).nullable().default(null),
  ...provenance,
});
export type RecommendedRow = z.infer<typeof recommended>;

export const calendarSchema = z
  .strictObject({
    id: z.string().regex(/^[A-Z0-9-]+$/),
    country: z.enum(CALENDAR_COUNTRIES),
    validFrom: date,
    validTo: date.nullable(),
    sources: z
      .array(
        z.strictObject({
          name: z.string().min(1),
          url: z.url(),
          version: z.string().min(1),
        }),
      )
      .min(1),
    variants: z.array(z.enum(CALENDAR_VARIANTS)).min(1),
    doses: z.array(row).min(1),
    checkups: z.array(row),
    recommended: z.array(recommended),
  })
  .superRefine((calendar, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
    if (calendar.validTo && calendar.validTo < calendar.validFrom) fail('validTo before validFrom');
    const rows = [...calendar.doses, ...calendar.checkups];
    for (const variant of calendar.variants) {
      const keys = rows
        .filter((r) => !r.variants || r.variants.includes(variant))
        .map((r) => r.key);
      if (new Set(keys).size !== keys.length) fail(`duplicate key in variant ${variant}`);
    }
    for (const r of [...rows, ...calendar.recommended]) {
      if (!marked(r)) fail(`${r.key}: a mark needs a reason and a reason a mark`);
    }
    for (const r of rows) {
      if (!r.key.startsWith(`${calendar.country}-`)) fail(`${r.key}: wrong country`);
      if (r.variants?.some((v) => !calendar.variants.includes(v)))
        fail(`${r.key}: unknown variant`);
      if (r.to && !r.from) fail(`${r.key}: end without start`);
      // 2000 is a leap year, so no unit is shortened by the sample date.
      if (r.from && r.to && ageDays(r.to) <= ageDays(r.from)) fail(`${r.key}: empty window`);
    }
  });
export type Calendar = z.infer<typeof calendarSchema>;

const ageDays = (age: CalendarAge) =>
  'days' in age
    ? age.days
    : 'weeks' in age
      ? age.weeks * 7
      : 'months' in age
        ? age.months * 30.4375
        : age.years * 365.25;

/** Throws on a broken data file: the server must not start with one. */
export function parseCalendars(files: readonly unknown[]): Calendar[] {
  const calendars = files.map((file) => calendarSchema.parse(file));
  const ids = calendars.map((c) => c.id);
  if (new Set(ids).size !== ids.length) throw new Error('calendars: duplicate id');
  for (const country of CALENDAR_COUNTRIES) {
    const versions = calendars
      .filter((c) => c.country === country)
      .sort((a, b) => a.validFrom.localeCompare(b.validFrom));
    versions.forEach((version, i) => {
      const next = versions[i + 1];
      if (next && (!version.validTo || version.validTo >= next.validFrom)) {
        throw new Error(`calendars: ${version.id} overlaps ${next.id}`);
      }
    });
  }
  return calendars;
}
