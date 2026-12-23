import { z } from 'zod';
import {
  consentKindSchema,
  familyParamsSchema,
  idSchema,
  instantSchema,
  localeSchema,
  withoutControls,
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
  textVersion: withoutControls(z.string()).min(1).max(40),
  locale: localeSchema,
});

export const consentParamsSchema = familyParamsSchema.extend({ kind: consentKindSchema });
/** Without `confirm` the server only reports what would be erased. */
export const withdrawConsentSchema = z.strictObject({ confirm: z.boolean().default(false) });
/** `scheduled`: the rows go once a pending export snapshot is ready, within 24 hours. */
export const erasureSchema = z.enum(['done', 'scheduled']);
export const withdrawConsentResponseSchema = z.object({
  withdrawn: z.boolean(),
  /** Absent in the preview, when nothing was withdrawn. */
  erasure: erasureSchema.optional(),
  /** Rows per section that are (or would be) erased, keyed by section name. */
  counts: z.record(z.string(), z.number().int().nonnegative()),
});

export type Consent = z.infer<typeof consentSchema>;
export type ConsentKind = z.infer<typeof consentKindSchema>;
