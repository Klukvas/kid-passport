import { z } from 'zod';
import { type PlainDateString } from '../time/index.js';
import { childDetailSchema, createChildSchemaFor } from './children.js';
import { idSchema, instantSchema, roleSchema, withoutControls } from './common.js';

/** One line, unlike the default of `optionalText`. */
const name = (max: number) =>
  withoutControls(z.string().trim())
    .max(max, 'too_long')
    .nullable()
    .transform((value) => value || null)
    .optional();

const familyFields = {
  name: name(80),
  /** How the creator is shown to other members. */
  displayName: name(60),
};

/** A family is created together with its first child. */
export const createFamilySchemaFor = (today: PlainDateString) =>
  z.strictObject({ ...familyFields, child: createChildSchemaFor(today) });
export const updateFamilySchema = z.strictObject(familyFields);

export const familySchema = z.object({
  id: idSchema,
  name: z.string().nullable(),
  status: z.enum(['ACTIVE', 'DELETION_PENDING', 'PURGING']),
  role: roleSchema,
  isOwner: z.boolean(),
  createdAt: instantSchema,
});

export const createFamilyResponseSchema = z.object({
  family: familySchema,
  child: childDetailSchema,
});

export type Family = z.infer<typeof familySchema>;
