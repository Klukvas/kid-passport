import { z } from 'zod';
import { idSchema, optionalText, phoneSchema, requiredText } from './common.js';

export const createDoctorSchema = z.strictObject({
  name: requiredText(120),
  specialty: optionalText(120),
  clinic: optionalText(160),
  phone: phoneSchema.nullable().optional(),
  address: optionalText(300),
});
export const updateDoctorSchema = createDoctorSchema.partial();

export const doctorSchema = z.object({
  id: idSchema,
  name: z.string(),
  specialty: z.string().nullable(),
  clinic: z.string().nullable(),
  phone: z.string().nullable(),
  address: z.string().nullable(),
  archived: z.boolean(),
});
export const doctorListSchema = z.object({ doctors: z.array(doctorSchema) });

export type Doctor = z.infer<typeof doctorSchema>;
