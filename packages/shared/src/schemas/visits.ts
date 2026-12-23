import { z } from 'zod';
import { idSchema, localTimeSchema, optionalText, plainDateSchema } from './common.js';

export const createVisitSchema = z.strictObject({
  visitOn: plainDateSchema,
  visitTime: localTimeSchema.nullable().optional(),
  doctorId: idSchema.nullable().optional(),
  reason: optionalText(500),
  prescriptions: optionalText(4000),
  nextVisitOn: plainDateSchema.nullable().optional(),
  nextVisitTime: localTimeSchema.nullable().optional(),
  documentIds: z.array(idSchema).max(20).optional(),
});
export const updateVisitSchema = createVisitSchema.partial();

export const visitSchema = z.object({
  id: idSchema,
  visitOn: plainDateSchema,
  visitTime: localTimeSchema.nullable(),
  doctorId: idSchema.nullable(),
  reason: z.string().nullable(),
  prescriptions: z.string().nullable(),
  nextVisitOn: plainDateSchema.nullable(),
  nextVisitTime: localTimeSchema.nullable(),
  documentIds: z.array(idSchema),
});
export const visitListSchema = z.object({ visits: z.array(visitSchema) });

export type Visit = z.infer<typeof visitSchema>;
