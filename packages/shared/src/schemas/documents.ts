import { z } from 'zod';
import {
  familyParamsSchema,
  idSchema,
  instantSchema,
  plainDateSchema,
  requiredLine,
  withoutControls,
} from './common.js';

export const DOCUMENT_CATEGORIES = [
  'BIRTH_CERTIFICATE',
  'MEDICAL_CERTIFICATE',
  'MEDICAL_REPORT',
  'INSURANCE',
  'VACCINATION',
  'OTHER',
] as const;
export const documentCategorySchema = z.enum(DOCUMENT_CATEGORIES);

export const DOCUMENT_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;
export const DOCUMENT_MAX_BYTES = 20 * 1024 * 1024;
/** Search decrypts every title of the family, so their number has a ceiling on every plan. */
export const DOCUMENTS_PER_FAMILY = 5000;

// A lone surrogate cannot be written into a header or stored faithfully.
const title = requiredLine(200).refine((value) => !/\p{Surrogate}/u.test(value), 'invalid');
/** An empty form field means "no date". */
const documentOn = z
  .union([z.literal('').transform(() => null), plainDateSchema])
  .nullable()
  .optional();

/** The text parts of an upload; they precede the file part. */
export const documentFieldsSchema = z.strictObject({
  title,
  category: documentCategorySchema,
  documentOn,
});
export const DOCUMENT_FIELDS = ['title', 'category', 'documentOn'] as const;
export const DOCUMENT_FILE_FIELD = 'file';

export const updateDocumentSchema = documentFieldsSchema.partial();

export const documentSchema = z.object({
  id: idSchema,
  childId: idSchema,
  title: z.string(),
  category: documentCategorySchema,
  documentOn: plainDateSchema.nullable(),
  mimeType: z.enum(DOCUMENT_MIME_TYPES),
  size: z.number().int().nonnegative(),
  createdAt: instantSchema,
  /** False when the plan leaves the document readable and deletable only. */
  editable: z.boolean(),
});

export const documentListQuerySchema = z.strictObject({
  childId: idSchema.optional(),
  category: documentCategorySchema.optional(),
  /** Bounds of the document date, inclusive; undated documents are outside any range. */
  from: plainDateSchema.optional(),
  to: plainDateSchema.optional(),
  q: withoutControls(z.string()).max(100, 'too_long').optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
export const documentListSchema = z.object({
  documents: z.array(documentSchema),
  nextCursor: z.string().nullable(),
});
export const documentListParamsSchema = familyParamsSchema;

/** Valid once, for two minutes: `GET /downloads/{token}`. */
export const downloadTokenSchema = z.object({
  token: z.string(),
  expiresAt: instantSchema,
});

export type DocumentCategory = z.infer<typeof documentCategorySchema>;
export type DocumentItem = z.infer<typeof documentSchema>;
export type DocumentList = z.infer<typeof documentListSchema>;
export type DownloadTokenResponse = z.infer<typeof downloadTokenSchema>;
