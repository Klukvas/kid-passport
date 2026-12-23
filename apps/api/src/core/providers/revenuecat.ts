import { safeEqual } from '../crypto/app-hmac.js';
import { header, hmacHex, type WebhookDelivery, type WebhookHeaders } from './webhook.js';

export const REVENUECAT = Symbol('REVENUECAT');

const TOLERANCE_SECONDS = 300;

export interface RevenueCatEvent {
  id: string;
  type: string;
  event_timestamp_ms: number;
  app_user_id?: string;
  original_app_user_id?: string;
  aliases?: string[];
  product_id?: string;
  entitlement_ids?: string[];
  expiration_at_ms?: number | null;
  grace_period_expiration_at_ms?: number | null;
  cancel_reason?: string;
  transaction_id?: string;
  original_transaction_id?: string;
  environment?: 'SANDBOX' | 'PRODUCTION';
  store?: string;
  purchased_at_ms?: number;
  period_type?: string;
  transferred_from?: string[];
  transferred_to?: string[];
}

export interface RevenueCatSubscription {
  productId: string;
  store: string;
  purchasedAt: Date;
  expiresAt: Date | null;
  /** The store transaction of the current period, `transaction_id` of the webhooks. */
  transactionId: string;
  sandbox: boolean;
  refundedAt: Date | null;
  unsubscribeDetectedAt: Date | null;
  billingIssueAt: Date | null;
  gracePeriodExpiresAt: Date | null;
  trial: boolean;
}

export interface RevenueCatSubscriber {
  appUserId: string;
  subscriptions: RevenueCatSubscription[];
}

export interface RevenueCatProvider {
  getSubscriber(appUserId: string): Promise<RevenueCatSubscriber>;
  /** The fixed Authorization header and, when configured, the timestamped HMAC. */
  verifyWebhook(rawBody: Buffer, headers: WebhookHeaders, now: Date): boolean;
}

export function verifyRevenueCatSignature(
  secrets: { authorization: string; hmacSecret?: string },
  rawBody: Buffer,
  headers: WebhookHeaders,
  now: Date,
): boolean {
  const authorization = header(headers, 'authorization');
  if (!authorization || !safeEqual(authorization, secrets.authorization)) return false;
  if (!secrets.hmacSecret) return true;
  const match = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(
    header(headers, 'x-revenuecat-webhook-signature') ?? '',
  );
  if (!match?.[1] || !match[2]) return false;
  if (Math.abs(now.getTime() / 1000 - Number(match[1])) > TOLERANCE_SECONDS) return false;
  const content = Buffer.concat([Buffer.from(`${match[1]}.`), rawBody]);
  return safeEqual(match[2], hmacHex(secrets.hmacSecret, content));
}

const EPOCH = Date.UTC(2026, 0, 1);
const DAY = 86_400_000;

/** Deterministic: ids are counters and the clock starts at a fixed date. */
export class FakeRevenueCat implements RevenueCatProvider {
  readonly secrets = { authorization: 'Bearer fake-revenuecat', hmacSecret: 'whsec_fake_rc' };
  readonly subscribers = new Map<string, RevenueCatSubscriber>();
  private counter = 0;

  async getSubscriber(appUserId: string): Promise<RevenueCatSubscriber> {
    return this.subscribers.get(appUserId) ?? { appUserId, subscriptions: [] };
  }

  verifyWebhook(rawBody: Buffer, headers: WebhookHeaders, now: Date): boolean {
    return verifyRevenueCatSignature(this.secrets, rawBody, headers, now);
  }

  /** Any type, including ones the server does not know. */
  event(type: string, appUserId: string, fields: Partial<RevenueCatEvent> = {}): RevenueCatEvent {
    const n = ++this.counter;
    return {
      id: `rc_evt_fake_${n}`,
      type,
      event_timestamp_ms: EPOCH + n * 1000,
      app_user_id: appUserId,
      original_app_user_id: appUserId,
      aliases: [appUserId],
      product_id: 'family_month',
      entitlement_ids: ['family'],
      expiration_at_ms: EPOCH + 30 * DAY,
      transaction_id: `rc_tx_fake_${n}`,
      purchased_at_ms: EPOCH + n * 1000,
      period_type: 'NORMAL',
      original_transaction_id: 'rc_tx_fake_original',
      environment: 'PRODUCTION',
      store: 'APP_STORE',
      ...fields,
    };
  }

  sign(event: RevenueCatEvent, at: Date): WebhookDelivery {
    const body = JSON.stringify({ api_version: '1.0', event });
    const t = Math.floor(at.getTime() / 1000);
    const signature = `t=${t},v1=${hmacHex(this.secrets.hmacSecret, `${t}.${body}`)}`;
    return {
      body,
      headers: {
        authorization: this.secrets.authorization,
        'x-revenuecat-webhook-signature': signature,
      },
    };
  }
}
