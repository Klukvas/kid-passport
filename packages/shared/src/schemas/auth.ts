import { z } from 'zod';
import {
  emailSchema,
  idSchema,
  instantSchema,
  localeSchema,
  timeZoneSchema,
  localTimeSchema,
} from './common.js';

export const userSchema = z.object({
  id: idSchema,
  email: z.string(),
  locale: localeSchema,
  timezone: z.string(),
  reminderTime: localTimeSchema,
  marketingOptIn: z.boolean(),
});

export const requestCodeSchema = z.strictObject({ email: emailSchema, locale: localeSchema });
/** Six digits normally; twelve after many failed attempts. */
export const CODE_LENGTHS = [6, 12] as const;
export const requestCodeResponseSchema = z.object({
  challengeId: idSchema,
  codeLength: z.literal(CODE_LENGTHS),
});

export const verifyCodeSchema = z.strictObject({
  challengeId: idSchema,
  email: emailSchema,
  // The store review code (REVIEW_LOGIN_CODE) may contain letters.
  code: z.string().regex(/^(\d{6}|[A-Za-z0-9_-]{12,64})$/, 'invalid_code'),
  client: z.enum(['mobile', 'web']),
  deviceLabel: z.string().trim().max(80, 'too_long').optional(),
  locale: localeSchema.optional(),
  timezone: timeZoneSchema.optional(),
});

export const tokenPairSchema = z.object({
  accessToken: z.string(),
  accessExpiresAt: instantSchema,
  refreshToken: z.string(),
});

export const mobileSessionResponseSchema = tokenPairSchema.extend({ user: userSchema });
/** The web session lives in an HttpOnly cookie. */
export const webSessionResponseSchema = z.object({ csrfToken: z.string(), user: userSchema });
export const verifyCodeResponseSchema = z.union([
  mobileSessionResponseSchema,
  webSessionResponseSchema,
]);

export const refreshSchema = z.strictObject({ refreshToken: z.string().min(1).max(200) });
export const refreshResponseSchema = tokenPairSchema;
export const csrfResponseSchema = z.object({ csrfToken: z.string() });

export type User = z.infer<typeof userSchema>;
export type TokenPair = z.infer<typeof tokenPairSchema>;
export type VerifyCodeRequest = z.input<typeof verifyCodeSchema>;
