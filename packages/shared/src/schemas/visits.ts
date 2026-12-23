import { z } from 'zod';
import { idSchema, localTimeSchema, optionalText, plainDateSchema } from './common.js';

const optionalDate = plainDateSchema.nullable().optional();
const optionalTime = localTimeSchema.nullable().optional();

interface VisitMoments {
  visitOn: string;
  visitTime?: string | null | undefined;
  nextVisitOn?: string | null | undefined;
  nextVisitTime?: string | null | undefined;
}

function checkMoments(visit: VisitMoments, ctx: z.RefinementCtx) {
  const fail = (field: keyof VisitMoments, message: string) =>
    ctx.addIssue({ code: 'custom', path: [field], message });
  const { visitOn, visitTime, nextVisitOn, nextVisitTime } = visit;
  if (!nextVisitOn) {
    if (nextVisitTime) fail('nextVisitOn', 'required');
  } else if (nextVisitOn < visitOn) {
    fail('nextVisitOn', 'invalid_date');
  } else if (nextVisitOn === visitOn && visitTime && nextVisitTime && nextVisitTime < visitTime) {
    fail('nextVisitTime', 'invalid_time');
  }
}

/** A PATCH body cannot be checked alone: the server runs this on the merged record. */
export const visitMomentsSchema = z
  .object({
    visitOn: plainDateSchema,
    visitTime: optionalTime,
    nextVisitOn: optionalDate,
    nextVisitTime: optionalTime,
  })
  .superRefine(checkMoments);

const visitFields = {
  visitOn: plainDateSchema,
  visitTime: optionalTime,
  doctorId: idSchema.nullable().optional(),
  reason: optionalText(500),
  prescriptions: optionalText(4000),
  nextVisitOn: optionalDate,
  nextVisitTime: optionalTime,
  documentIds: z
    .array(idSchema)
    .max(20)
    .refine((ids) => new Set(ids).size === ids.length, 'invalid')
    .optional(),
};

export const createVisitSchema = z.strictObject(visitFields).superRefine(checkMoments);
export const updateVisitSchema = z.strictObject(visitFields).partial();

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
