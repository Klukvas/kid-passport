import { z } from 'zod';
import { idSchema, instantSchema } from './common.js';

export const createTransferSchema = z.discriminatedUnion('kind', [
  /** The owner hands the family over to the other parent, at once. */
  z.strictObject({ kind: z.literal('DIRECT'), toMembershipId: idSchema }),
  /** The other parent asks for it; it happens after 14 days without an objection. */
  z.strictObject({ kind: z.literal('RECOVERY') }),
]);

export const transferSchema = z.strictObject({
  id: idSchema,
  kind: z.enum(['DIRECT', 'RECOVERY']),
  status: z.enum(['PENDING', 'COMPLETED', 'OBJECTED', 'CANCELED']),
  fromMembershipId: idSchema,
  toMembershipId: idSchema,
  createdAt: instantSchema,
  effectiveAt: instantSchema,
  resolvedAt: instantSchema.nullable(),
});
export const transferListSchema = z.strictObject({
  transfers: z.array(transferSchema),
  /** After an objection no new request is accepted until this moment. */
  recoveryBlockedUntil: instantSchema.nullable(),
});

export const objectByTokenSchema = z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'invalid'),
});

export type CreateTransfer = z.input<typeof createTransferSchema>;
export type OwnershipTransfer = z.infer<typeof transferSchema>;
