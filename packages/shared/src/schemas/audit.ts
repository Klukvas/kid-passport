import { z } from 'zod';
import { idSchema, instantSchema, roleSchema } from './common.js';

export const auditQuerySchema = z.strictObject({
  cursor: z
    .string()
    .regex(/^[1-9]\d{0,17}$/, 'invalid')
    .optional(),
});

export const auditEntrySchema = z.strictObject({
  id: z.string(),
  createdAt: instantSchema,
  action: z.string(),
  target: z.string().nullable(),
  targetId: idSchema.nullable(),
  childId: idSchema.nullable(),
  /** Null for the system and for anonymous openings of an emergency link. */
  actor: z
    .strictObject({
      membershipId: idSchema.nullable(),
      displayName: z.string().nullable(),
      role: roleSchema.nullable(),
    })
    .nullable(),
  /** Ids and enum values only. */
  metadata: z.record(z.string(), z.string()).nullable(),
});
export const auditPageSchema = z.strictObject({
  entries: z.array(auditEntrySchema),
  /** Pass as `cursor` for the older page; null at the end. */
  nextCursor: z.string().nullable(),
});

export type AuditEntryView = z.infer<typeof auditEntrySchema>;
export type AuditPage = z.infer<typeof auditPageSchema>;
