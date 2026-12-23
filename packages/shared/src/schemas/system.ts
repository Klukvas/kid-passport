import { z } from 'zod';
import { instantSchema } from './common.js';

export const healthResponseSchema = z.object({ status: z.literal('ok') });
export const readyResponseSchema = healthResponseSchema;

/** Exists only under NODE_ENV=test, for end-to-end runs. */
export const testMailboxSchema = z.object({
  messages: z.array(
    z.object({
      to: z.string(),
      subject: z.string(),
      text: z.string(),
      code: z.string().optional(),
      sentAt: instantSchema,
    }),
  ),
});
export const testMailboxQuerySchema = z.strictObject({ to: z.string().optional() });
