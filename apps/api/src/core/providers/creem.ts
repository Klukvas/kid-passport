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
  metadata: Record<string, string>;
  mode: 'test' | 'prod';
}

export interface CreemCheckoutInput {
  productId: string;
  requestId: string;
  customerEmail: string;
  successUrl: string;
  metadata: Record<string, string>;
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
  changeProduct(subscriptionId: string, productId: string): Promise<void>;
  getSubscription(subscriptionId: string): Promise<CreemSubscription | null>;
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

/** Deterministic: ids are counters and the clock starts at a fixed date. */
export class FakeCreem implements CreemProvider {
  readonly secret = 'whsec_fake_creem';
  readonly subscriptions = new Map<string, CreemSubscription>();
  private counter = 0;

  async createCheckout(input: CreemCheckoutInput) {
    const checkoutId = this.id('ch');
    void input;
    return { checkoutId, checkoutUrl: `https://checkout.invalid/${checkoutId}` };
  }

  async portalLink(customerId: string) {
    return { url: `https://portal.invalid/${customerId}`, expiresAt: new Date(EPOCH + DAY) };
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
    this.subscription({ ...current, ...changes, updated_at: iso(EPOCH + ++this.counter * 1000) });
  }

  private id(prefix: string): string {
    return `${prefix}_fake_${++this.counter}`;
  }
}
