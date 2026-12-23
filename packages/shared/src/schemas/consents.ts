import { z } from 'zod';
import {
  consentKindSchema,
  familyParamsSchema,
  idSchema,
  instantSchema,
  localeSchema,
} from './common.js';

/** Version of the consent texts in the dictionaries; a grant of any other version is refused. */
export const CONSENT_TEXT_VERSION = 'draft-1';

export const consentSchema = z.object({
  userId: idSchema,
  kind: consentKindSchema,
  textVersion: z.string(),
  locale: localeSchema,
  grantedAt: instantSchema,
  withdrawnAt: instantSchema.nullable(),
});
export const consentListSchema = z.object({ consents: z.array(consentSchema) });

export const grantConsentSchema = z.strictObject({
  kind: consentKindSchema,
  textVersion: z.string().min(1).max(40),
  locale: localeSchema,
});

export const consentParamsSchema = familyParamsSchema.extend({ kind: consentKindSchema });
/** Without `confirm` the server only reports what would be erased. */
export const withdrawConsentSchema = z.strictObject({ confirm: z.boolean().default(false) });
export const withdrawConsentResponseSchema = z.object({
  withdrawn: z.boolean(),
  /** Rows per section that are (or would be) erased, keyed by section name. */
  counts: z.record(z.string(), z.number().int().nonnegative()),
});

export type Consent = z.infer<typeof consentSchema>;
export type ConsentKind = z.infer<typeof consentKindSchema>;
