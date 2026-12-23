import { randomUUID } from 'node:crypto';
import { safeEqual } from '../crypto/app-hmac.js';
import { header, hmacHex, type WebhookDelivery, type WebhookHeaders } from './webhook.js';

export const CREEM = Symbol('CREEM');

export interface CreemSubscription {
  id: string;
  object: 'subscription';
  status: string;
  product: string;
  customer: string;
  current_period_start_date: string;
  current_period_end_date: string;
  canceled_at: string | null;
  updated_at: string;
  last_transaction_id: string | null;
  last_transaction?: CreemTransaction | null;
  metadata: Record<string, string>;
  mode: string;
}

export interface CreemTransaction {
  id: string;
  /** `paid`, `refunded`, `chargeback` and others. */
  status: string;
  amount: number;
  amount_paid?: number | null;
  currency: string;
  /** Milliseconds. */
  period_start?: number | null;
  period_end?: number | null;
}

export interface CreemCheckout {
  status: string;
  productId: string;
  checkoutUrl: string | null;
  subscriptionId: string | null;
}

export interface CreemCheckoutInput {
  productId: string;
  requestId: string;
  customerEmail: string;
  successUrl: string;
  metadata: Record<string, string>;
  /** Only for a family that never had a subscription. */
  trialDays?: number;
}

export interface CreemEvent {
  id: string;
  eventType: string;
  created_at: number;
  object: object;
}

export interface CreemProvider {
  createCheckout(input: CreemCheckoutInput): Promise<{ checkoutId: string; checkoutUrl: string }>;
  portalLink(customerId: string): Promise<{ url: string; expiresAt: Date }>;
  cancelSubscription(subscriptionId: string, mode: 'immediate' | 'scheduled'): Promise<void>;
  resumeSubscription(subscriptionId: string): Promise<void>;
  changeProduct(
    subscriptionId: string,
    productId: string,
    behavior: 'proration-charge-immediately' | 'proration-none',
  ): Promise<void>;
  getSubscription(subscriptionId: string): Promise<CreemSubscription | null>;
  getCheckout(checkoutId: string): Promise<CreemCheckout | null>;
  /** `creem-signature`: hex HMAC-SHA256 of the raw body. */
  verifyWebhook(rawBody: Buffer, headers: WebhookHeaders): boolean;
}

export function verifyCreemSignature(
  secret: string,
  rawBody: Buffer,
  headers: WebhookHeaders,
): boolean {
  const signature = header(headers, 'creem-signature');
  return signature !== undefined && safeEqual(signature, hmacHex(secret, rawBody));
}

const EPOCH = Date.UTC(2026, 0, 1);
const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();

interface FakeCheckout {
  input: CreemCheckoutInput;
  status: 'pending' | 'completed';
  subscriptionId: string | null;
  deliveries: WebhookDelivery[];
}

/**
 * The helpers are deterministic: ids are counters and the clock starts at a fixed date. What a
 * checkout of the running server creates has random ids and real dates, so that a local payment
 * works against a database that has seen earlier runs.
 */
export class FakeCreem implements CreemProvider {
  readonly secret = 'whsec_fake_creem';
  readonly subscriptions = new Map<string, CreemSubscription>();
  readonly checkouts = new Map<string, FakeCheckout>();
  private counter = 0;

  constructor(private readonly siteUrl = 'http://localhost:3000') {}

  async createCheckout(input: CreemCheckoutInput) {
    const checkoutId = `ch_fake_${randomUUID()}`;
    this.checkouts.set(checkoutId, {
      input,
      status: 'pending',
      subscriptionId: null,
      deliveries: [],
    });
    return { checkoutId, checkoutUrl: this.checkoutUrl(checkoutId) };
  }

  async getCheckout(checkoutId: string): Promise<CreemCheckout | null> {
    const checkout = this.checkouts.get(checkoutId);
    if (!checkout) return null;
    return {
      status: checkout.status,
      productId: checkout.input.productId,
      checkoutUrl: this.checkoutUrl(checkoutId),
      subscriptionId: checkout.subscriptionId,
    };
  }

  /** The payment: the subscription and the webhooks Creem would send. Null: no such checkout. */
  completeCheckout(checkoutId: string, now = new Date()): WebhookDelivery[] | null {
    const checkout = this.checkouts.get(checkoutId);
    if (!checkout) return null;
    if (checkout.status === 'completed') return checkout.deliveries;
    const { productId, metadata, requestId } = checkout.input;
    const start = now.getTime();
    const end = start + (productId.includes('year') ? 365 : 30) * DAY;
    const transaction = {
      id: `tran_fake_${randomUUID()}`,
      status: 'paid',
      amount: 0,
      currency: 'USD',
      period_start: start,
      period_end: end,
    };
    const subscription = this.subscription({
      id: `sub_fake_${randomUUID()}`,
      product: productId,
      customer: `cust_fake_${randomUUID()}`,
      current_period_start_date: iso(start),
      current_period_end_date: iso(end),
      updated_at: iso(start),
      last_transaction_id: transaction.id,
      last_transaction: transaction,
      metadata,
    });
    checkout.status = 'completed';
    checkout.subscriptionId = subscription.id;
    const event = (eventType: string, object: object) =>
      this.sign({ ...this.event(eventType, object), id: `evt_fake_${randomUUID()}` });
    checkout.deliveries = [
      event('checkout.completed', {
        id: checkoutId,
        object: 'checkout',
        request_id: requestId,
        subscription,
        metadata,
        mode: 'test',
      }),
      event('subscription.active', subscription),
      event('subscription.paid', subscription),
    ];
    return checkout.deliveries;
  }

  successUrl(checkoutId: string): string | null {
    return this.checkouts.get(checkoutId)?.input.successUrl ?? null;
  }

  async portalLink(customerId: string) {
    return { url: `${this.siteUrl}/?portal=${customerId}`, expiresAt: new Date(Date.now() + DAY) };
  }

  async cancelSubscription(subscriptionId: string, mode: 'immediate' | 'scheduled') {
    this.update(subscriptionId, { status: mode === 'immediate' ? 'canceled' : 'scheduled_cancel' });
  }

  async resumeSubscription(subscriptionId: string) {
    this.update(subscriptionId, { status: 'active' });
  }

  async changeProduct(subscriptionId: string, productId: string) {
    this.update(subscriptionId, { product: productId });
  }

  async getSubscription(subscriptionId: string) {
    return this.subscriptions.get(subscriptionId) ?? null;
  }

  verifyWebhook(rawBody: Buffer, headers: WebhookHeaders): boolean {
    return verifyCreemSignature(this.secret, rawBody, headers);
  }

  subscription(overrides: Partial<CreemSubscription> = {}): CreemSubscription {
    const id = overrides.id ?? this.id('sub');
    const subscription: CreemSubscription = {
      id,
      object: 'subscription',
      status: 'active',
      product: 'prod_fake_month',
      customer: 'cust_fake_1',
      current_period_start_date: iso(EPOCH),
      current_period_end_date: iso(EPOCH + 30 * DAY),
      canceled_at: null,
      updated_at: iso(EPOCH + ++this.counter * 1000),
      last_transaction_id: `tran_fake_${this.counter}`,
      metadata: {},
      mode: 'test',
      ...overrides,
    };
    this.subscriptions.set(id, subscription);
    return subscription;
  }

  /** Any event type, including ones the server does not know. The object is copied. */
  event(eventType: string, object: object): CreemEvent {
    const id = this.id('evt');
    return { id, eventType, created_at: EPOCH + this.counter * 1000, object: { ...object } };
  }

  sign(event: CreemEvent): WebhookDelivery {
    const body = JSON.stringify(event);
    return { body, headers: { 'creem-signature': hmacHex(this.secret, body) } };
  }

  private update(id: string, changes: Partial<CreemSubscription>): void {
    const current = this.subscriptions.get(id);
    if (!current) throw new Error('unknown subscription');
    const updated_at = iso(Math.max(Date.now(), Date.parse(current.updated_at) + 1));
    this.subscriptions.set(id, { ...current, ...changes, updated_at });
  }

  private checkoutUrl(checkoutId: string): string {
    return `${this.siteUrl}/api/billing/fake-checkout/${checkoutId}`;
  }

  private id(prefix: string): string {
    return `${prefix}_fake_${++this.counter}`;
  }
}
