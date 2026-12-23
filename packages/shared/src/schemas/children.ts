import { z } from 'zod';
import {
  bloodGroupSchema,
  calendarCountrySchema,
  calendarVariantSchema,
  childStatusSchema,
  idSchema,
  optionalText,
  plainDateSchema,
  requiredText,
  sexSchema,
} from './common.js';

const childFields = {
  firstName: requiredText(60),
  lastName: optionalText(60),
  birthDate: plainDateSchema,
  sex: sexSchema.nullable().optional(),
  calendarCountry: calendarCountrySchema.nullable().optional(),
  calendarVariant: calendarVariantSchema.nullable().optional(),
};

export const createChildSchema = z.strictObject(childFields);
export const updateChildSchema = z.strictObject(childFields).partial();

// Separate routes: the blood group stays editable on every plan, notes do not.
export const putBloodGroupSchema = z.strictObject({ bloodGroup: bloodGroupSchema.nullable() });
export const putNotesSchema = z.strictObject({
  notes: z
    .string()
    .trim()
    .max(4000, 'too_long')
    .nullable()
    .transform((value) => value || null),
});

const ageSchema = z.object({ years: z.number().int(), months: z.number().int() });

export const childSummarySchema = z.strictObject({
  id: idSchema,
  firstName: z.string(),
  lastName: z.string().nullable(),
  hasPhoto: z.boolean(),
  age: ageSchema,
  status: childStatusSchema,
  /** False when the plan or status makes the child read-only. */
  writable: z.boolean(),
});

export const childDetailSchema = childSummarySchema.extend({
  birthDate: plainDateSchema,
  sex: sexSchema.nullable(),
  calendarCountry: calendarCountrySchema.nullable(),
  calendarVariant: calendarVariantSchema.nullable(),
  bloodGroup: bloodGroupSchema.nullable(),
  notes: z.string().nullable(),
});

/** Parents receive the detail shape, everyone else the summary. */
export const childResponseSchema = z.union([childDetailSchema, childSummarySchema]);
export const childListSchema = z.object({ children: z.array(childResponseSchema) });

export type CreateChild = z.input<typeof createChildSchema>;
export type ChildSummary = z.infer<typeof childSummarySchema>;
export type ChildDetail = z.infer<typeof childDetailSchema>;
export type BloodGroup = z.infer<typeof bloodGroupSchema>;
