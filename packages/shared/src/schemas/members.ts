import { z } from 'zod';
import { idSchema, instantSchema, roleSchema } from './common.js';

export const memberSchema = z.strictObject({
  /** Membership id. */
  id: idSchema,
  userId: idSchema,
  displayName: z.string().nullable(),
  role: roleSchema,
  isOwner: z.boolean(),
  expiresAt: instantSchema.nullable(),
  /** The term has passed: no access until a parent extends it. */
  expired: z.boolean(),
  version: z.number().int(),
  joinedAt: instantSchema,
});
export const memberListSchema = z.strictObject({ members: z.array(memberSchema) });

/**
 * Needed when the change would delete records of a parent: the sum of `deleted` in the preview the
 * person saw.
 */
const confirmSchema = z.number().int().min(0, 'invalid');

export const updateMemberSchema = z.strictObject({
  role: roleSchema.optional(),
  /** End of access; null removes it (never for a nanny). */
  accessExpiresAt: instantSchema.nullable().optional(),
  confirm: confirmSchema.optional(),
});
export const removeMemberQuerySchema = z.strictObject({
  confirm: z
    .string()
    .regex(/^\d{1,7}$/, 'invalid')
    .transform(Number)
    .optional(),
});
/** The body may be left out. */
export const leaveFamilySchema = z.strictObject({ confirm: confirmSchema.optional() }).prefault({});
export const removedMemberSchema = z.strictObject({
  /** Open invitations of the family that were switched off with the removal. */
  invitesRevoked: z.number().int(),
});

const countsSchema = z.record(z.string(), z.number().int());
/** What the end of a parent's membership does with the records they created, per section. */
export const removalPreviewSchema = z.strictObject({ moved: countsSchema, deleted: countsSchema });

export type Member = z.infer<typeof memberSchema>;
export type UpdateMember = z.input<typeof updateMemberSchema>;
export type RemovalPreview = z.infer<typeof removalPreviewSchema>;
