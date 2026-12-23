import { z } from 'zod';
import {
  idSchema,
  instantSchema,
  localeSchema,
  localTimeSchema,
  planNameSchema,
  roleSchema,
  timeZoneSchema,
  withoutControls,
} from './common.js';

/** The e-mail is deliberately absent: it cannot be changed here. */
export const updateMeSchema = z
  .strictObject({
    locale: localeSchema,
    timezone: timeZoneSchema,
    reminderTime: localTimeSchema,
    marketingOptIn: z.boolean(),
  })
  .partial();

export const sessionSchema = z.object({
  id: idSchema,
  kind: z.enum(['MOBILE', 'WEB']),
  deviceLabel: z.string().nullable(),
  createdAt: instantSchema,
  lastSeenAt: instantSchema,
  current: z.boolean(),
});
export const sessionListSchema = z.object({ sessions: z.array(sessionSchema) });
export const sessionParamsSchema = z.strictObject({ sessionId: idSchema });

export const meAccessSchema = z.object({
  families: z.array(
    z.object({
      familyId: idSchema,
      name: z.string().nullable(),
      role: roleSchema,
      isOwner: z.boolean(),
      version: z.number().int(),
      expiresAt: instantSchema.nullable(),
    }),
  ),
});

/** Strict and free of money: the apps receive this and must never learn a price from it. */
export const familyEntitlementSchema = z.strictObject({
  familyId: idSchema,
  plan: planNameSchema,
  /** Null for relatives and nannies, like `multipleSubscriptions`. */
  accessUntil: instantSchema.nullable(),
  activeChildId: idSchema.nullable(),
  multipleSubscriptions: z.boolean().nullable(),
  limits: z.strictObject({
    activeChildren: z.number().int().nullable(),
    documents: z.number().int().nullable(),
    storageBytes: z.number().int(),
    parsesPerMonth: z.number().int(),
    parents: z.number().int(),
  }),
});
export const meEntitlementsSchema = z.object({ families: z.array(familyEntitlementSchema) });

export const putDeviceSchema = z.strictObject({
  platform: z.enum(['ios', 'android', 'web']),
  expoPushToken: withoutControls(z.string()).max(200).nullable().optional(),
});

export const noticeSchema = z.object({
  id: idSchema,
  kind: z.string(),
  familyId: idSchema.nullable(),
  params: z.record(z.string(), z.string()).nullable(),
  readAt: instantSchema.nullable(),
  createdAt: instantSchema,
});
export const noticeListSchema = z.object({ notices: z.array(noticeSchema) });
export const noticeParamsSchema = z.strictObject({ noticeId: idSchema });

export type MeAccess = z.infer<typeof meAccessSchema>;
export type FamilyEntitlement = z.infer<typeof familyEntitlementSchema>;
export type Notice = z.infer<typeof noticeSchema>;
