import { createHash, randomUUID } from 'node:crypto';
import { storeEntitlement, storeProducts } from '@kp/config';
import { z } from 'zod';
import { type CreemSubscription } from '../../core/providers/creem.js';
import { creemTransactionSchema } from '../../core/providers/creem-api.js';
import { type RevenueCatSubscription } from '../../core/providers/revenuecat.js';
import { type BillingPeriod } from '../../generated/prisma/client.js';
import { RECONCILE, type EventData } from './fold.js';

/** An event as it will be stored; the subscription is missing when it concerns none. */
export interface NewEvent {
  externalEventId: string;
  subscriptionId: string | null;
  subjectRef: string | null;
  externalTransactionId: string | null;
  type: string;
  occurredAt: Date;
  payload: EventData;
  sandbox: boolean;
  /** Stored, but left out of the projection. */
  ignoredReason: string | null;
}

/** Creem product ids by period. The first id of a list is the one sold now. */
export interface CreemProducts {
  MONTH: readonly string[];
  YEAR: readonly string[];
}

export function creemProducts(monthly: string | undefined, yearly: string | undefined) {
  const ids = (value: string | undefined, fallback: string) =>
    (value ?? fallback)
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean);
  return {
    MONTH: ids(monthly, 'prod_fake_month'),
    YEAR: ids(yearly, 'prod_fake_year'),
  } satisfies CreemProducts;
}

export const periodOfProduct = (
  products: CreemProducts,
  productId: string,
): BillingPeriod | undefined =>
  products.MONTH.includes(productId)
    ? 'MONTH'
    : products.YEAR.includes(productId)
      ? 'YEAR'
      : undefined;

const CREEM_TYPES = new Set([
  'checkout.completed',
  'refund.created',
  'dispute.created',
  ...[
    'active',
    'paid',
    'trialing',
    'update',
    'scheduled_cancel',
    'canceled',
    'past_due',
    'unpaid',
    'expired',
    'paused',
  ].map((name) => `subscription.${name}`),
]);

const reference = z.union([z.string(), z.object({ id: z.string() }).transform(({ id }) => id)]);
const metadata = z.record(z.string(), z.unknown()).nullish();

const creemSubscriptionObject = z.object({
  id: z.string(),
  status: z.string(),
  product: reference,
  customer: reference.nullish(),
  current_period_start_date: z.string().nullish(),
  current_period_end_date: z.string().nullish(),
  updated_at: z.string().nullish(),
  last_transaction_id: z.string().nullish(),
  last_transaction: creemTransactionSchema.nullish(),
  metadata,
  mode: z.string().nullish(),
});

const creemCheckoutObject = z.object({
  id: z.string(),
  request_id: z.string().nullish(),
  subscription: z.union([z.string(), z.object({ id: z.string(), metadata }).loose()]).nullish(),
  metadata,
  mode: z.string().nullish(),
});

const creemReturnObject = z.object({
  status: z.string().nullish(),
  refund_amount: z.number().nullish(),
  transaction: z
    .object({
      id: z.string(),
      status: z.string().nullish(),
      amount: z.number().nullish(),
      amount_paid: z.number().nullish(),
      subscription: reference.nullish(),
    })
    .nullish(),
  subscription: z.union([z.string(), z.object({ id: z.string(), metadata }).loose()]).nullish(),
  created_at: z.number().nullish(),
  mode: z.string().nullish(),
});

export const creemEventSchema = z.object({
  id: z.string().min(1).max(200),
  eventType: z.string().min(1).max(100),
  created_at: z.number(),
  object: z.record(z.string(), z.unknown()),
});

export interface CreemNormalised {
  event: NewEvent;
  /** Ours, from the checkout metadata. */
  familyRef?: string;
  intentId?: string;
  productId?: string;
}

const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);
const isTestMode = (mode: string | null | undefined) =>
  !!mode && mode !== 'prod' && mode !== 'live';
const FULL_RETURN = new Set(['refunded', 'chargeback']);
const instant = (value: string | number | null | undefined) => {
  const date = value == null || value === '' ? null : new Date(value);
  return date && !Number.isNaN(date.getTime()) ? date : null;
};

/** The period of a Creem subscription: of its last transaction when the provider sends it. */
function creemPeriod(s: z.output<typeof creemSubscriptionObject> | CreemSubscription) {
  const tx = s.last_transaction;
  return {
    periodStart: instant(tx?.period_start ?? s.current_period_start_date)?.toISOString(),
    periodEnd: instant(tx?.period_end ?? s.current_period_end_date)?.toISOString(),
    ...(tx && { amount: tx.amount_paid ?? tx.amount, currency: tx.currency }),
  };
}

/** Null: the body does not have the documented shape. */
export function fromCreem(body: unknown, products: CreemProducts): CreemNormalised | null {
  const parsed = creemEventSchema.safeParse(body);
  if (!parsed.success) return null;
  const { id, eventType: type, created_at, object } = parsed.data;
  const event: NewEvent = {
    externalEventId: id,
    subscriptionId: null,
    subjectRef: null,
    externalTransactionId: null,
    type,
    occurredAt: new Date(created_at),
    payload: {},
    sandbox: isTestMode(text(object.mode)),
    ignoredReason: null,
  };
  if (!CREEM_TYPES.has(type)) return { event: { ...event, ignoredReason: 'unhandled_type' } };
  const refs = (meta: z.output<typeof metadata>) => ({
    familyRef: text(meta?.familyRef),
    intentId: text(meta?.intentId),
  });

  if (type === 'checkout.completed') {
    const checkout = creemCheckoutObject.safeParse(object);
    if (!checkout.success) return null;
    const { subscription, request_id } = checkout.data;
    const found = typeof subscription === 'string' ? { id: subscription } : subscription;
    const { familyRef, intentId = text(request_id) } = refs(checkout.data.metadata);
    return {
      familyRef,
      intentId,
      event: { ...event, subscriptionId: found?.id ?? null, subjectRef: familyRef ?? null },
    };
  }

  if (type === 'refund.created' || type === 'dispute.created') {
    const returned = creemReturnObject.safeParse(object);
    if (!returned.success) return null;
    const { transaction, subscription, refund_amount, status } = returned.data;
    const found = typeof subscription === 'string' ? { id: subscription } : subscription;
    const paid = transaction?.amount_paid ?? transaction?.amount;
    const full =
      type === 'dispute.created' ||
      (status !== 'failed' &&
        status !== 'pending' &&
        (FULL_RETURN.has(transaction?.status ?? '') ||
          (refund_amount != null && paid != null && refund_amount >= paid)));
    const at = instant(returned.data.created_at) ?? event.occurredAt;
    const { familyRef, intentId } = refs(
      typeof subscription === 'object' ? (subscription?.metadata as never) : null,
    );
    return {
      familyRef,
      intentId,
      event: {
        ...event,
        subscriptionId: found?.id ?? transaction?.subscription ?? null,
        subjectRef: familyRef ?? null,
        externalTransactionId: transaction?.id ?? null,
        payload: full ? { refunded: true, refundedAt: at.toISOString() } : {},
      },
    };
  }

  const subscription = creemSubscriptionObject.safeParse(object);
  if (!subscription.success) return null;
  const s = subscription.data;
  const period = periodOfProduct(products, s.product);
  const { familyRef, intentId } = refs(s.metadata);
  return {
    familyRef,
    intentId,
    productId: s.product,
    event: {
      ...event,
      // Orders events: a manual resend gets a new event id and `created_at`.
      occurredAt: instant(s.updated_at) ?? event.occurredAt,
      subscriptionId: s.id,
      subjectRef: familyRef ?? null,
      externalTransactionId: s.last_transaction?.id ?? s.last_transaction_id ?? null,
      payload: {
        status: s.status,
        period,
        customerId: s.customer ?? undefined,
        ...creemPeriod(s),
      },
      ignoredReason: period ? null : 'unknown_product',
    },
  };
}

const stable = (value: object) =>
  createHash('sha256')
    .update(JSON.stringify(value, Object.keys(value).sort()))
    .digest('hex')
    .slice(0, 32);

/** The state read from the Creem API as an event of the same set. */
export function creemReconcile(s: CreemSubscription, products: CreemProducts): CreemNormalised {
  const tx = s.last_transaction;
  const period = periodOfProduct(products, s.product);
  const refunded = !!tx && FULL_RETURN.has(tx.status);
  const occurredAt = instant(s.updated_at) ?? new Date();
  const status =
    {
      active: 'ACTIVE',
      trialing: 'ACTIVE',
      scheduled_cancel: 'CANCEL_SCHEDULED',
      past_due: 'PAST_DUE',
      unpaid: 'PAUSED',
      paused: 'PAUSED',
      expired: 'PAUSED',
      canceled: 'ENDED',
    }[s.status] ?? undefined;
  const payload: EventData = {
    status,
    period,
    customerId: s.customer || undefined,
    ...creemPeriod(s),
    // Only a payment the provider confirms; an active status alone gives nothing.
    paid: tx?.status === 'paid' || s.status === 'trialing',
    trial: s.status === 'trialing' || undefined,
    ...(refunded && { refunded: true }),
  };
  const transaction = tx?.id ?? s.last_transaction_id;
  return {
    familyRef: text(s.metadata.familyRef),
    intentId: text(s.metadata.intentId),
    productId: s.product,
    event: {
      externalEventId: `reconcile:${s.id}:${stable({ ...payload, transaction, at: occurredAt })}`,
      subscriptionId: s.id,
      subjectRef: text(s.metadata.familyRef) ?? null,
      externalTransactionId: transaction,
      type: RECONCILE,
      occurredAt,
      payload,
      sandbox: isTestMode(s.mode),
      ignoredReason: period ? null : 'unknown_product',
    },
  };
}

const RC_TYPES = new Set([
  'INITIAL_PURCHASE',
  'RENEWAL',
  'SUBSCRIPTION_EXTENDED',
  'CANCELLATION',
  'UNCANCELLATION',
  'BILLING_ISSUE',
  'SUBSCRIPTION_PAUSED',
  'EXPIRATION',
  'PRODUCT_CHANGE',
  'REFUND_REVERSED',
]);

export const revenueCatEventSchema = z.object({
  api_version: z.string().optional(),
  event: z.object({
    id: z.string().min(1).max(200),
    type: z.string().min(1).max(100),
    event_timestamp_ms: z.number(),
    app_user_id: z.string().nullish(),
    original_app_user_id: z.string().nullish(),
    aliases: z.array(z.string()).nullish(),
    product_id: z.string().nullish(),
    entitlement_ids: z.array(z.string()).nullish(),
    purchased_at_ms: z.number().nullish(),
    expiration_at_ms: z.number().nullish(),
    grace_period_expiration_at_ms: z.number().nullish(),
    period_type: z.string().nullish(),
    cancel_reason: z.string().nullish(),
    transaction_id: z.string().nullish(),
    environment: z.string().nullish(),
    store: z.string().nullish(),
    transferred_from: z.array(z.string()).nullish(),
    transferred_to: z.array(z.string()).nullish(),
  }),
});
export type RevenueCatBody = z.output<typeof revenueCatEventSchema>['event'];

const storePeriod = (productId: string | null | undefined): BillingPeriod | undefined =>
  productId && Object.hasOwn(storeProducts, productId)
    ? storeProducts[productId as keyof typeof storeProducts]
    : undefined;

/** One subscription per payer and store: a store allows one of a group at a time. */
export const storeSubscriptionId = (userId: string, store: string) =>
  `${userId}:${store.toLowerCase()}`;

export function fromRevenueCat(e: RevenueCatBody, userId: string | null): NewEvent {
  const known = RC_TYPES.has(e.type);
  const period = storePeriod(e.product_id);
  const ours = period && (e.entitlement_ids?.includes(storeEntitlement) ?? true);
  const iso = (ms: number | null | undefined) => instant(ms)?.toISOString();
  const refunded = e.type === 'CANCELLATION' && e.cancel_reason === 'CUSTOMER_SUPPORT';
  return {
    externalEventId: e.id,
    subscriptionId: userId && e.store ? storeSubscriptionId(userId, e.store) : null,
    subjectRef: userId,
    externalTransactionId: e.transaction_id ?? null,
    type: e.type,
    occurredAt: new Date(e.event_timestamp_ms),
    payload: {
      period,
      periodStart: iso(e.purchased_at_ms),
      periodEnd: iso(e.expiration_at_ms),
      graceUntil: iso(e.grace_period_expiration_at_ms),
      trial: e.period_type === 'TRIAL' || undefined,
      cancelReason: e.cancel_reason ?? undefined,
      ...(refunded && { refunded: true, refundedAt: new Date(e.event_timestamp_ms).toISOString() }),
    },
    sandbox: e.environment === 'SANDBOX',
    ignoredReason: !known
      ? 'unhandled_type'
      : !ours
        ? 'unknown_product'
        : !userId
          ? 'unknown_user'
          : null,
  };
}

/** Null for a product that is not ours. */
export function storeReconcile(
  userId: string,
  s: RevenueCatSubscription,
  now = new Date(),
): NewEvent | null {
  const period = storePeriod(s.productId);
  if (!period) return null;
  const inGrace = !!s.gracePeriodExpiresAt && s.gracePeriodExpiresAt > now;
  const status = inGrace
    ? 'PAST_DUE'
    : !s.expiresAt || s.expiresAt <= now
      ? 'ENDED'
      : s.unsubscribeDetectedAt
        ? 'CANCEL_SCHEDULED'
        : 'ACTIVE';
  const payload: EventData = {
    status,
    period,
    periodStart: s.purchasedAt.toISOString(),
    periodEnd: s.expiresAt?.toISOString(),
    graceUntil: s.gracePeriodExpiresAt?.toISOString(),
    paid: true,
    trial: s.trial || undefined,
    ...(s.refundedAt && { refunded: true, refundedAt: s.refundedAt.toISOString() }),
  };
  return {
    externalEventId: `reconcile:${randomUUID()}`,
    subscriptionId: storeSubscriptionId(userId, s.store),
    subjectRef: userId,
    externalTransactionId: s.transactionId,
    type: RECONCILE,
    occurredAt: now,
    payload,
    sandbox: s.sandbox,
    ignoredReason: null,
  };
}
