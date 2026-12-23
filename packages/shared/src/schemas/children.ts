import { z } from 'zod';
import { type Role } from '../permissions/matrix.js';
import { adultOn, type PlainDateString } from '../time/index.js';
import {
  bloodGroupSchema,
  calendarCountrySchema,
  calendarVariantSchema,
  childStatusSchema,
  idSchema,
  instantSchema,
  optionalLine,
  plainDateSchema,
  requiredLine,
  sexSchema,
  withoutControls,
} from './common.js';

/** Not in the future, and the child has not come of age by `today`. */
export const birthDateSchema = (today: PlainDateString) =>
  plainDateSchema
    .refine((value) => value <= today, { message: 'date_in_future', abort: true })
    .refine((value) => adultOn(value) > today, 'invalid_date');

interface CalendarChoice {
  calendarCountry?: string | null | undefined;
  calendarVariant?: string | null | undefined;
}

function checkCalendar(value: CalendarChoice, ctx: z.RefinementCtx) {
  if (value.calendarVariant && value.calendarCountry !== 'PL') {
    ctx.addIssue({ code: 'custom', path: ['calendarVariant'], message: 'invalid' });
  }
}

/** Only Poland has calendar variants. After a PATCH, run this on the merged record. */
export const childCalendarSchema = z
  .object({
    calendarCountry: calendarCountrySchema.nullable().optional(),
    calendarVariant: calendarVariantSchema.nullable().optional(),
  })
  .superRefine(checkCalendar);

const childFields = (today: PlainDateString) => ({
  firstName: requiredLine(60),
  lastName: optionalLine(60),
  birthDate: birthDateSchema(today),
  sex: sexSchema.nullable().optional(),
  calendarCountry: calendarCountrySchema.nullable().optional(),
  calendarVariant: calendarVariantSchema.nullable().optional(),
});

/** `today` is the current date in the requester's time zone. */
export const createChildSchemaFor = (today: PlainDateString) =>
  z.strictObject(childFields(today)).superRefine(checkCalendar);
/** The birth date is checked only when it is sent; see `childCalendarSchema` for the calendar. */
export const updateChildSchemaFor = (today: PlainDateString) =>
  z.strictObject(childFields(today)).partial();

// Separate routes: the blood group stays editable on every plan, notes do not.
export const putBloodGroupSchema = z.strictObject({ bloodGroup: bloodGroupSchema.nullable() });
export const putNotesSchema = z.strictObject({
  notes: withoutControls(z.string().trim(), { multiline: true })
    .max(4000, 'too_long')
    .nullable()
    .transform((value) => value || null),
});

const ageSchema = z.strictObject({ years: z.number().int(), months: z.number().int() });

export const childSummarySchema = z.strictObject({
  id: idSchema,
  firstName: z.string(),
  hasPhoto: z.boolean(),
  age: ageSchema,
  status: childStatusSchema,
  /** False when the plan or status makes the child read-only. */
  writable: z.boolean(),
});

export const childDetailSchema = childSummarySchema.extend({
  lastName: z.string().nullable(),
  birthDate: plainDateSchema,
  sex: sexSchema.nullable(),
  calendarCountry: calendarCountrySchema.nullable(),
  calendarVariant: calendarVariantSchema.nullable(),
  bloodGroup: bloodGroupSchema.nullable(),
  notes: z.string().nullable(),
});

/** What the server serialises with: parents get the detail shape, everyone else the summary. */
export function childResponseSchemaFor(role: Role) {
  return role === 'PARENT' ? childDetailSchema : childSummarySchema;
}

/** For clients, which parse whatever their role receives. */
export const childResponseSchema = z.union([childDetailSchema, childSummarySchema]);
export const childListSchema = z.object({ children: z.array(childResponseSchema) });

export type CreateChild = z.input<ReturnType<typeof createChildSchemaFor>>;
export type ChildSummary = z.infer<typeof childSummarySchema>;
export type ChildDetail = z.infer<typeof childDetailSchema>;
export type BloodGroup = z.infer<typeof bloodGroupSchema>;

export const deletedChildListSchema = z.strictObject({
  children: z.array(
    z.strictObject({
      id: idSchema,
      firstName: z.string(),
      birthDate: plainDateSchema,
      deletedAt: instantSchema,
      /** Restoring is possible until this moment. */
      restoreUntil: instantSchema,
    }),
  ),
});
export const childStateSchema = z.strictObject({
  id: idSchema,
  status: childStatusSchema,
  writable: z.boolean(),
});
