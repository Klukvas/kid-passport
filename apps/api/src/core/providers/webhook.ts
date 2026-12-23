import { createHmac } from 'node:crypto';

export type WebhookHeaders = Record<string, string | string[] | undefined>;

export interface WebhookDelivery {
  /** The exact bytes that were signed. */
  body: string;
  headers: Record<string, string>;
}

export function hmacHex(secret: string, content: string | Buffer): string {
  return createHmac('sha256', secret).update(content).digest('hex');
}

export function header(headers: WebhookHeaders, name: string): string | undefined {
  const value = headers[name];
  return Array.isArray(value) ? value[0] : value;
}

/** A provider retries the same event. */
export const duplicated = (delivery: WebhookDelivery): WebhookDelivery[] => [delivery, delivery];

/** Delivery order is not guaranteed: the newest first. */
export const reordered = (deliveries: readonly WebhookDelivery[]): WebhookDelivery[] =>
  [...deliveries].reverse();
