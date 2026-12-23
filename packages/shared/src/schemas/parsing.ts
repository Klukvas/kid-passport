import { z } from 'zod';
import { plainDateSchema } from './common.js';
import { createVisitSchema } from './visits.js';

/** Text copied from the document for the parent to check; it is stored nowhere. */
export const parseDraftSchema = z.strictObject({
  visitOn: plainDateSchema.nullable(),
  doctorName: z.string().max(200).nullable(),
  prescriptions: z.string().max(4000).nullable(),
  nextVisitOn: plainDateSchema.nullable(),
});

export const PARSE_STATUSES = ['draft', 'unreadable', 'not_medical', 'unsupported'] as const;

export const parseResultSchema = z.object({
  /** `unsupported`: too large or too long to be read; nothing was sent or counted. */
  status: z.enum(PARSE_STATUSES),
  draft: parseDraftSchema.nullable(),
});

/** The values the parent confirms. The server adds the parsed document to `documentIds`. */
export const confirmParseSchema = createVisitSchema.refine(
  // One of the twenty places of a visit is taken by the parsed document.
  ({ documentIds }) => (documentIds?.length ?? 0) < 20,
  { path: ['documentIds'], message: 'too_long' },
);

export const parsingStatusSchema = z.object({
  /** False when the feature is switched off: offer no action. */
  available: z.boolean(),
  usedThisMonth: z.number().int().nonnegative(),
  /** Zero without the family plan. */
  monthlyLimit: z.number().int().nonnegative(),
});

export type ParseDraft = z.infer<typeof parseDraftSchema>;
export type ParseResult = z.infer<typeof parseResultSchema>;
export type ParsingStatus = z.infer<typeof parsingStatusSchema>;
