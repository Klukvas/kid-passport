import { z } from 'zod';
import { idSchema, instantSchema, planNameSchema } from './common.js';

export const billingPeriodSchema = z.enum(['month', 'year']);

/** Website only: the one response of the API that holds prices. Amounts are in minor units. */
export const webPlansSchema = z.strictObject({
  currency: z.string(),
  trialDays: z.number().int(),
  plans: z.array(z.strictObject({ period: billingPeriodSchema, amount: z.number().int() })),
});

/** The price and the product are chosen by the server; anything else in the body is refused. */
export const checkoutSchema = z.strictObject({ period: billingPeriodSchema });
export const changePeriodSchema = checkoutSchema;
export const checkoutResponseSchema = z.strictObject({ url: z.string() });
export const portalResponseSchema = z.strictObject({ url: z.string(), expiresAt: instantSchema });

export const subscriptionStatusSchema = z.enum([
  'ACTIVE',
  'CANCEL_SCHEDULED',
  'PAST_DUE',
  'PAUSED',
  'ENDED',
]);

/** The account page of the website. */
export const familyBillingSchema = z.strictObject({
  plan: planNameSchema,
  accessUntil: instantSchema.nullable(),
  multipleSubscriptions: z.boolean(),
  /** False while a checkout would be refused with ALREADY_SUBSCRIBED. */
  canSubscribe: z.boolean(),
  activeChildId: idSchema.nullable(),
  /** Null: the owner may change the active child now. */
  activeChildChangeableAt: instantSchema.nullable(),
  subscriptions: z.array(
    z.strictObject({
      source: z.enum(['web', 'app_store']),
      period: billingPeriodSchema.nullable(),
      status: subscriptionStatusSchema,
      currentPeriodEnd: instantSchema.nullable(),
      accessUntil: instantSchema.nullable(),
      /** Portal, resume and change of period are for the person who pays. */
      isPayer: z.boolean(),
      /** Asked to cancel, not yet confirmed by the provider; the server keeps trying. */
      cancelPending: z.boolean(),
    }),
  ),
});

/** The App User ID to configure the store SDK with before a purchase. */
export const storeIntentResponseSchema = z.strictObject({ appUserId: idSchema });

/** Free of prices and addresses: the iOS app receives it. */
export const storeSyncResponseSchema = z.strictObject({
  plan: planNameSchema,
  accessUntil: instantSchema.nullable(),
  /**
   * `linked_elsewhere`: the purchases of this account belong to another family.
   * `none`: the store reports no running subscription.
   */
  state: z.enum(['active', 'linked_elsewhere', 'none']),
});

export const activeChildSchema = z.strictObject({ childId: idSchema });
export const activeChildResponseSchema = z.strictObject({
  activeChildId: idSchema.nullable(),
  activeChildChangeableAt: instantSchema.nullable(),
});

export type WebPlans = z.infer<typeof webPlansSchema>;
export type FamilyBilling = z.infer<typeof familyBillingSchema>;
export type StoreSync = z.infer<typeof storeSyncResponseSchema>;
