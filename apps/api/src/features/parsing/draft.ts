import {
  optionalLine,
  optionalText,
  plainDateSchema,
  type ParseDraft,
  type ParseResult,
} from '@kp/shared';
import { z } from 'zod';

const value = z.string().nullable();
/** Exactly these keys: an answer that adds any other (advice, a diagnosis) is discarded whole. */
const answerSchema = z.strictObject({
  document: z.enum(['medical', 'not_medical', 'unreadable']),
  visitOn: value,
  doctorName: value,
  prescriptions: value,
  nextVisitOn: value,
});

const neutral = (status: 'unreadable' | 'not_medical'): ParseResult => ({ status, draft: null });

/** A value that breaks its rule is left empty rather than cut: the parent reads the document. */
function checked(schema: z.ZodType<string | null | undefined>, input: string | null) {
  const parsed = schema.safeParse(input);
  return parsed.success ? (parsed.data ?? null) : null;
}

export function toResult(answer: unknown): ParseResult {
  const parsed = answerSchema.safeParse(answer);
  if (!parsed.success) return neutral('unreadable');
  const { document, ...fields } = parsed.data;
  if (document !== 'medical') return neutral(document);
  const date = (input: string | null) => {
    const result = plainDateSchema.safeParse(input);
    return result.success ? result.data : null;
  };
  const visitOn = date(fields.visitOn);
  const next = date(fields.nextVisitOn);
  const draft: ParseDraft = {
    visitOn,
    doctorName: checked(optionalLine(200), fields.doctorName),
    prescriptions: checked(optionalText(4000), fields.prescriptions),
    nextVisitOn: next && visitOn && next < visitOn ? null : next,
  };
  const empty = Object.values(draft).every((field) => field === null);
  return empty ? neutral('unreadable') : { status: 'draft', draft };
}
