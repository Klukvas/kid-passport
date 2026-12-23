import { z } from 'zod';
import { ApiError } from '../http/errors.js';
import {
  verifyCreemSignature,
  type CreemCheckout,
  type CreemCheckoutInput,
  type CreemProvider,
  type CreemSubscription,
  type CreemTransaction,
} from './creem.js';
import { providerJson } from './http.js';
import { type WebhookHeaders } from './webhook.js';

/** Creem sends related objects either as an id or embedded. */
const reference = z.union([z.string(), z.object({ id: z.string() }).transform(({ id }) => id)]);

export const creemTransactionSchema = z.object({
  id: z.string(),
  status: z.string(),
  amount: z.number(),
  amount_paid: z.number().nullish(),
  currency: z.string(),
  period_start: z.number().nullish(),
  period_end: z.number().nullish(),
});

export const creemSubscriptionSchema = z.object({
  id: z.string(),
  status: z.string(),
  product: reference,
  customer: reference,
  current_period_start_date: z.string().nullish(),
  current_period_end_date: z.string().nullish(),
  canceled_at: z.string().nullish(),
  updated_at: z.string().nullish(),
  last_transaction_id: z.string().nullish(),
  last_transaction: creemTransactionSchema.nullish(),
  metadata: z.record(z.string(), z.unknown()).nullish(),
  mode: z.string().nullish(),
});

const checkoutSchema = z.object({
  id: z.string(),
  status: z.string(),
  product: reference,
  checkout_url: z.string().nullish(),
  subscription: reference.nullish(),
});

const portalSchema = z.object({
  customer_portal_link: z.url(),
  expires_at: z.union([z.string(), z.number()]).nullish(),
});

function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new ApiError('PROVIDER_UNAVAILABLE');
  return result.data;
}

/** https://docs.creem.io/api-reference */
export class CreemApi implements CreemProvider {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly webhookSecret: string,
  ) {}

  async createCheckout(input: CreemCheckoutInput) {
    const created = parse(
      z.object({ id: z.string(), checkout_url: z.url() }),
      await this.call('/v1/checkouts', {
        product_id: input.productId,
        request_id: input.requestId,
        customer: { email: input.customerEmail },
        success_url: input.successUrl,
        metadata: input.metadata,
        ...(input.trialDays && { trial_period_days: input.trialDays }),
      }),
    );
    return { checkoutId: created.id, checkoutUrl: created.checkout_url };
  }

  async getCheckout(checkoutId: string): Promise<CreemCheckout | null> {
    const body = await this.call('/v1/checkouts', undefined, { checkout_id: checkoutId });
    if (body === null) return null;
    const checkout = parse(checkoutSchema, body);
    return {
      status: checkout.status,
      productId: checkout.product,
      checkoutUrl: checkout.checkout_url ?? null,
      subscriptionId: checkout.subscription ?? null,
    };
  }

  async portalLink(customerId: string) {
    const link = parse(
      portalSchema,
      await this.call('/v1/customers/billing', { customer_id: customerId }),
    );
    return {
      url: link.customer_portal_link,
      // The documented links are short-lived; assume an hour when none is stated.
      expiresAt: new Date(link.expires_at ?? Date.now() + 3_600_000),
    };
  }

  async cancelSubscription(subscriptionId: string, mode: 'immediate' | 'scheduled') {
    // The mode is always sent: the default is a setting of the store.
    await this.change(subscriptionId, 'cancel', {
      mode,
      ...(mode === 'scheduled' && { onExecute: 'cancel' }),
    });
  }

  async resumeSubscription(subscriptionId: string) {
    await this.change(subscriptionId, 'resume', {});
  }

  async changeProduct(subscriptionId: string, productId: string, behavior: string) {
    await this.change(subscriptionId, 'upgrade', {
      product_id: productId,
      update_behavior: behavior,
    });
  }

  async getSubscription(subscriptionId: string): Promise<CreemSubscription | null> {
    const body = await this.call('/v1/subscriptions', undefined, {
      subscription_id: subscriptionId,
    });
    if (body === null) return null;
    const found = parse(creemSubscriptionSchema, body);
    let last: CreemTransaction | null = found.last_transaction ?? null;
    if (!last && found.last_transaction_id) {
      const transaction = await this.call('/v1/transactions', undefined, {
        transaction_id: found.last_transaction_id,
      });
      last = transaction === null ? null : parse(creemTransactionSchema, transaction);
    }
    return {
      id: found.id,
      object: 'subscription',
      status: found.status,
      product: found.product,
      customer: found.customer,
      current_period_start_date: found.current_period_start_date ?? '',
      current_period_end_date: found.current_period_end_date ?? '',
      canceled_at: found.canceled_at ?? null,
      updated_at: found.updated_at ?? new Date().toISOString(),
      last_transaction_id: found.last_transaction_id ?? last?.id ?? null,
      last_transaction: last,
      metadata: Object.fromEntries(
        Object.entries(found.metadata ?? {}).map(([key, value]) => [key, String(value)]),
      ),
      mode: found.mode ?? 'prod',
    };
  }

  verifyWebhook(rawBody: Buffer, headers: WebhookHeaders): boolean {
    return verifyCreemSignature(this.webhookSecret, rawBody, headers);
  }

  private async change(subscriptionId: string, action: string, body: object): Promise<void> {
    const path = `/v1/subscriptions/${encodeURIComponent(subscriptionId)}/${action}`;
    if ((await this.call(path, body)) === null) throw new ApiError('PROVIDER_UNAVAILABLE');
  }

  private call(path: string, body?: object, query: Record<string, string> = {}) {
    const url = new URL(path, this.baseUrl);
    url.search = new URLSearchParams(query).toString();
    return providerJson(url, { 'x-api-key': this.apiKey }, body);
  }
}
