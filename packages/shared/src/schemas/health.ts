import { z } from 'zod';
import {
  idSchema,
  instantSchema,
  optionalLine,
  optionalText,
  requiredLine,
  requiredText,
} from './common.js';

const position = z.number().int().min(0).max(1000).optional();
const stored = { id: idSchema, position: z.number().int(), updatedAt: instantSchema };

export const createAllergySchema = z.strictObject({
  allergen: requiredLine(200),
  reaction: optionalText(1000),
  action: optionalText(1000),
  position,
});
export const updateAllergySchema = createAllergySchema.partial();
export const allergySchema = z.object({
  ...stored,
  allergen: z.string(),
  reaction: z.string().nullable(),
  action: z.string().nullable(),
});
export const allergyListSchema = z.object({ allergies: z.array(allergySchema) });

export const createMedicationSchema = z.strictObject({
  name: requiredLine(200),
  dosage: optionalLine(200),
  note: optionalText(1000),
  position,
});
export const updateMedicationSchema = createMedicationSchema.partial();
export const medicationSchema = z.object({
  ...stored,
  name: z.string(),
  dosage: z.string().nullable(),
  note: z.string().nullable(),
});
export const medicationListSchema = z.object({ medications: z.array(medicationSchema) });

export const createConditionSchema = z.strictObject({ text: requiredText(2000), position });
export const updateConditionSchema = createConditionSchema.partial();
export const conditionSchema = z.object({ ...stored, text: z.string() });
export const conditionListSchema = z.object({ conditions: z.array(conditionSchema) });

export type Allergy = z.infer<typeof allergySchema>;
export type Medication = z.infer<typeof medicationSchema>;
export type Condition = z.infer<typeof conditionSchema>;
