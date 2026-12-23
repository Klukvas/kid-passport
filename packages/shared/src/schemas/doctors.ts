import { z } from 'zod';
import { idSchema, optionalLine, optionalText, phoneSchema, requiredLine } from './common.js';

export const createDoctorSchema = z.strictObject({
  name: requiredLine(120),
  specialty: optionalLine(120),
  clinic: optionalLine(160),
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
