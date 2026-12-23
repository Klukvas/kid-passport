import { z } from 'zod';
import { SECTION_IDS } from '../permissions/sections.js';
import { idSchema, instantSchema, optionalLine, roleSchema } from './common.js';

/** Crockford base32: no I, L, O or U, so that a code can be read aloud. */
export const INVITE_CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const INVITE_CODE_LENGTH = 8;

/** What a person typed: any case, spaces and hyphens; O reads as 0, I and L as 1. */
export function normalizeInviteCode(value: string): string {
  return value.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
}

const codeSchema = z
  .string()
  .max(32, 'invalid_code')
  .transform(normalizeInviteCode)
  .refine(
    (value) =>
      value.length === INVITE_CODE_LENGTH &&
      [...value].every((char) => INVITE_CODE_ALPHABET.includes(char)),
    'invalid_code',
  );
const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{22}$/, 'invalid');

export const createInviteSchema = z.strictObject({
  role: roleSchema,
  /** Required for a nanny, optional for a relative, not allowed for a parent. */
  accessExpiresAt: instantSchema.nullable().optional(),
  /** Tells the parents' open invitations apart; never shown as the member's name. */
  label: optionalLine(60),
});

export const inviteSchema = z.strictObject({
  id: idSchema,
  role: roleSchema,
  label: z.string().nullable(),
  accessExpiresAt: instantSchema.nullable(),
  expiresAt: instantSchema,
  createdAt: instantSchema,
});
export const inviteListSchema = z.strictObject({ invites: z.array(inviteSchema) });
/** The secrets are shown once: the server keeps only their hashes. */
export const createdInviteSchema = z.strictObject({
  invite: inviteSchema,
  code: z.string(),
  token: z.string(),
  url: z.string(),
});

export const previewInviteSchema = z.union([
  z.strictObject({ token: tokenSchema }),
  z.strictObject({ code: codeSchema }),
]);
/** `displayName` is required unless the person was a member of this family and has one. */
export const acceptInviteSchema = z.union([
  z.strictObject({ token: tokenSchema, displayName: optionalLine(60) }),
  z.strictObject({ code: codeSchema, displayName: optionalLine(60) }),
]);

export const invitePreviewSchema = z.strictObject({
  familyName: z.string().nullable(),
  role: roleSchema,
  accessExpiresAt: instantSchema.nullable(),
  expiresAt: instantSchema,
  sections: z.array(
    z.strictObject({
      id: z.enum(SECTION_IDS),
      access: z.enum(['edit', 'view', 'limited', 'none']),
    }),
  ),
});
export const acceptedInviteSchema = z.strictObject({
  familyId: idSchema,
  role: roleSchema,
  accessExpiresAt: instantSchema.nullable(),
});

export type CreateInvite = z.input<typeof createInviteSchema>;
export type Invite = z.infer<typeof inviteSchema>;
export type CreatedInvite = z.infer<typeof createdInviteSchema>;
export type InvitePreview = z.infer<typeof invitePreviewSchema>;
export type AcceptedInvite = z.infer<typeof acceptedInviteSchema>;
