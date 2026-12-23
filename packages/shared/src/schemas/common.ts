import { z } from 'zod';
import { ERROR_CODES, FIELD_ERROR_CODES } from '../errors/index.js';
import { ROLES } from '../permissions/matrix.js';
import { isLocalTime, isPlainDate, isTimeZone } from '../time/index.js';

// Validation messages are field error codes; clients translate them.
export const idSchema = z.guid('invalid');
export const plainDateSchema = z.string().refine(
  (value) => isPlainDate(value) && value >= '1900-01-01' && value <= '2100-12-31',
  // Later checks do date arithmetic and must not see an unparseable value.
  { message: 'invalid_date', abort: true },
);
export const localTimeSchema = z.string().refine(isLocalTime, 'invalid_time');
export const timeZoneSchema = z.string().max(64).refine(isTimeZone, 'invalid_timezone');
export const instantSchema = z.iso.datetime();
export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email('invalid_email'));
export const phoneSchema = z
  .string()
  .trim()
  .max(32, 'too_long')
  .regex(/^\+?[\d ().-]+$/, 'invalid_phone')
  .refine((value) => value.replace(/\D/g, '').length >= 3, 'invalid_phone');

export const requiredText = (max: number) =>
  z.string().trim().min(1, 'required').max(max, 'too_long');
/** Optional free text: an empty string or null clears the value. */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, 'too_long')
    .nullable()
    .transform((value) => value || null)
    .optional();

export const LOCALES = ['uk', 'pl', 'en'] as const;
export const localeSchema = z.enum(LOCALES);
export const roleSchema = z.enum(ROLES);
export const consentKindSchema = z.enum(['HEALTH_DATA', 'DOCUMENTS', 'DOCUMENT_PARSING']);
export const planNameSchema = z.enum(['free', 'family']);
export const calendarCountrySchema = z.enum(['UA', 'PL']);
export const calendarVariantSchema = z.enum(['base', '5w1', '6w1', '6w1-2p1']);
export const sexSchema = z.enum(['FEMALE', 'MALE']);
export const childStatusSchema = z.enum(['ACTIVE', 'ARCHIVED', 'DELETION_PENDING', 'PURGING']);
export const bloodGroupSchema = z.enum(['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-']);

export const familyParamsSchema = z.strictObject({ familyId: idSchema });
export const childParamsSchema = z.strictObject({ familyId: idSchema, childId: idSchema });
/** Routes on one item: `.../:itemId` under a family or a child. */
export const familyItemParamsSchema = familyParamsSchema.extend({ itemId: idSchema });
export const childItemParamsSchema = childParamsSchema.extend({ itemId: idSchema });

export const emptySchema = z.strictObject({});

export const errorResponseSchema = z.object({
  error: z.object({
    code: z.enum(ERROR_CODES),
    requestId: z.string(),
    fields: z.array(z.object({ path: z.string(), code: z.enum(FIELD_ERROR_CODES) })).optional(),
  }),
});
export type ErrorResponse = z.infer<typeof errorResponseSchema>;
