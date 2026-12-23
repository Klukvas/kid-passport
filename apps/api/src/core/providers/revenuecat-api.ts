import { z } from 'zod';
import { ApiError } from '../http/errors.js';
import { providerJson } from './http.js';
import {
  verifyRevenueCatSignature,
  type RevenueCatProvider,
  type RevenueCatSubscriber,
} from './revenuecat.js';
import { type WebhookHeaders } from './webhook.js';

const date = z.coerce.date().nullish();

const subscriberSchema = z.object({
  subscriber: z.object({
    subscriptions: z.record(
      z.string(),
      z.object({
        store: z.string(),
        purchase_date: z.coerce.date(),
        expires_date: date,
        store_transaction_id: z.union([z.string(), z.number()]),
        is_sandbox: z.boolean(),
        refunded_at: date,
        unsubscribe_detected_at: date,
        billing_issues_detected_at: date,
        grace_period_expires_date: date,
        period_type: z.string().nullish(),
      }),
    ),
  }),
});

/** https://www.revenuecat.com/docs/api-v1 */
export class RevenueCatApi implements RevenueCatProvider {
  constructor(
    private readonly baseUrl: string,
    private readonly secrets: { apiKey: string; authorization: string; hmacSecret?: string },
  ) {}

  async getSubscriber(appUserId: string): Promise<RevenueCatSubscriber> {
    const url = new URL(`/v1/subscribers/${encodeURIComponent(appUserId)}`, this.baseUrl);
    const parsed = subscriberSchema.safeParse(
      await providerJson(url, { authorization: `Bearer ${this.secrets.apiKey}` }),
    );
    if (!parsed.success) throw new ApiError('PROVIDER_UNAVAILABLE');
    return {
      appUserId,
      subscriptions: Object.entries(parsed.data.subscriber.subscriptions).map(([productId, s]) => ({
        productId,
        store: s.store,
        purchasedAt: s.purchase_date,
        expiresAt: s.expires_date ?? null,
        transactionId: String(s.store_transaction_id),
        sandbox: s.is_sandbox,
        refundedAt: s.refunded_at ?? null,
        unsubscribeDetectedAt: s.unsubscribe_detected_at ?? null,
        billingIssueAt: s.billing_issues_detected_at ?? null,
        gracePeriodExpiresAt: s.grace_period_expires_date ?? null,
        trial: s.period_type === 'trial',
      })),
    };
  }

  verifyWebhook(rawBody: Buffer, headers: WebhookHeaders, now: Date): boolean {
    return verifyRevenueCatSignature(this.secrets, rawBody, headers, now);
  }
}
