import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { type AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CreemApi } from '../../src/core/providers/creem-api.js';
import { RevenueCatApi } from '../../src/core/providers/revenuecat-api.js';
import { hmacHex } from '../../src/core/providers/webhook.js';
import { type TestApp } from '../helpers/app.js';
import { bearer } from '../helpers/auth.js';
import { hasAccess, newFamily, onWeb, postWebhook, startBilling } from './support.js';
import request from 'supertest';

interface Seen {
  method: string;
  path: string;
  headers: IncomingMessage['headers'];
  body: unknown;
}

let server: Server;
let base: string;
let seen: Seen[] = [];
let answer: (seen: Seen) => { status?: number; body?: unknown; location?: string };

beforeAll(async () => {
  server = createServer((incoming, outgoing) => {
    let raw = '';
    incoming.on('data', (chunk) => (raw += chunk));
    incoming.on('end', () => {
      const entry = {
        method: incoming.method!,
        path: incoming.url!,
        headers: incoming.headers,
        body: raw ? JSON.parse(raw) : null,
      };
      seen.push(entry);
      const { status = 200, body = {}, location } = answer(entry);
      outgoing.writeHead(status, {
        'content-type': 'application/json',
        ...(location && { location }),
      });
      outgoing.end(JSON.stringify(body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.close();
});
beforeEach(() => {
  seen = [];
});

const END = Date.now() + 30 * 86_400_000;
/** As documented for GET /v1/subscriptions. */
const subscription = (familyRef: string, extra: object = {}) => ({
  id: 'sub_real_1',
  mode: 'prod',
  object: 'subscription',
  product: { id: 'prod_live_month', object: 'product', price: 399, currency: 'USD' },
  customer: { id: 'cust_real_1', email: 'customer@emaildomain' },
  status: 'active',
  last_transaction_id: 'tran_real_1',
  current_period_start_date: new Date().toISOString(),
  current_period_end_date: new Date(END).toISOString(),
  canceled_at: null,
  updated_at: new Date().toISOString(),
  metadata: { familyRef },
  ...extra,
});
const transaction = {
  id: 'tran_real_1',
  object: 'transaction',
  status: 'paid',
  amount: 399,
  amount_paid: 491,
  currency: 'USD',
  period_start: Date.now(),
  period_end: END,
};

describe('Creem adapter', () => {
  const api = () => new CreemApi(base, 'creem_key', 'whsec');

  it('sends the documented requests with the key in x-api-key', async () => {
    answer = ({ path }) =>
      path === '/v1/checkouts'
        ? { body: { id: 'ch_1', checkout_url: 'https://checkout.creem.example/ch_1' } }
        : path === '/v1/customers/billing'
          ? { body: { customer_portal_link: 'https://portal.creem.example/x' } }
          : { body: {} };
    const creem = api();
    expect(
      await creem.createCheckout({
        productId: 'prod_1',
        requestId: 'intent',
        customerEmail: 'a@test.example',
        successUrl: 'https://web.test/back',
        metadata: { familyRef: 'ref' },
      }),
    ).toEqual({ checkoutId: 'ch_1', checkoutUrl: 'https://checkout.creem.example/ch_1' });
    await creem.portalLink('cust_1');
    await creem.cancelSubscription('sub_1', 'scheduled');
    await creem.cancelSubscription('sub_1', 'immediate');
    await creem.resumeSubscription('sub_1');
    await creem.changeProduct('sub_1', 'prod_2', 'proration-none');
    expect(seen.map((s) => [s.method, s.path, s.body])).toEqual([
      [
        'POST',
        '/v1/checkouts',
        {
          product_id: 'prod_1',
          request_id: 'intent',
          customer: { email: 'a@test.example' },
          success_url: 'https://web.test/back',
          metadata: { familyRef: 'ref' },
        },
      ],
      ['POST', '/v1/customers/billing', { customer_id: 'cust_1' }],
      ['POST', '/v1/subscriptions/sub_1/cancel', { mode: 'scheduled', onExecute: 'cancel' }],
      ['POST', '/v1/subscriptions/sub_1/cancel', { mode: 'immediate' }],
      ['POST', '/v1/subscriptions/sub_1/resume', {}],
      [
        'POST',
        '/v1/subscriptions/sub_1/upgrade',
        { product_id: 'prod_2', update_behavior: 'proration-none' },
      ],
    ]);
    expect(seen.every((s) => s.headers['x-api-key'] === 'creem_key')).toBe(true);
  });

  it('reads a subscription and fetches its last transaction', async () => {
    answer = ({ path }) =>
      path.startsWith('/v1/transactions') ? { body: transaction } : { body: subscription('ref') };
    const found = await api().getSubscription('sub_real_1');
    expect(found).toMatchObject({
      product: 'prod_live_month',
      customer: 'cust_real_1',
      last_transaction: { status: 'paid', period_end: END },
    });
    expect(seen.map((s) => s.path)).toEqual([
      '/v1/subscriptions?subscription_id=sub_real_1',
      '/v1/transactions?transaction_id=tran_real_1',
    ]);
  });

  it('gives null for 404 and one error, without details, for anything else', async () => {
    answer = () => ({ status: 404 });
    expect(await api().getSubscription('sub_x')).toBeNull();
    expect(await api().getCheckout('ch_x')).toBeNull();
    for (const response of [
      { status: 500, body: { message: 'secret detail' } },
      { status: 401 },
      { body: { unexpected: true } },
      { status: 302, location: `${base}/elsewhere` },
    ]) {
      answer = () => response;
      await expect(api().getSubscription('sub_x')).rejects.toThrow(/^PROVIDER_UNAVAILABLE$/);
    }
    expect(seen.some((s) => s.path === '/elsewhere')).toBe(false);
  });
});

describe('RevenueCat adapter', () => {
  it('reads the documented subscriber response with the secret key', async () => {
    answer = () => ({
      body: {
        request_date: '2019-07-26T17:40:10Z',
        subscriber: {
          entitlements: {},
          subscriptions: {
            family_year: {
              auto_resume_date: null,
              billing_issues_detected_at: null,
              expires_date: '2019-08-14T21:07:40Z',
              grace_period_expires_date: null,
              is_sandbox: true,
              original_purchase_date: '2019-02-21T00:42:05Z',
              period_type: 'trial',
              purchase_date: '2019-07-14T20:07:40Z',
              refunded_at: null,
              store: 'app_store',
              store_transaction_id: 1000000652379790,
              unsubscribe_detected_at: '2019-07-17T22:48:38Z',
            },
          },
        },
      },
    });
    const api = new RevenueCatApi(base, { apiKey: 'sk_key', authorization: 'Bearer x' });
    const found = await api.getSubscriber('user-1');
    expect(found.subscriptions).toEqual([
      expect.objectContaining({
        productId: 'family_year',
        transactionId: '1000000652379790',
        sandbox: true,
        trial: true,
        expiresAt: new Date('2019-08-14T21:07:40Z'),
        unsubscribeDetectedAt: new Date('2019-07-17T22:48:38Z'),
      }),
    ]);
    expect(seen[0]).toMatchObject({
      path: '/v1/subscribers/user-1',
      headers: { authorization: 'Bearer sk_key' },
    });
    answer = () => ({ status: 429 });
    await expect(api.getSubscriber('user-1')).rejects.toThrow('PROVIDER_UNAVAILABLE');
  });
});

describe('the server with the real adapters', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await startBilling({
      CREEM_PROVIDER: 'creem',
      CREEM_API_URL: base,
      CREEM_API_KEY: 'creem_key',
      CREEM_WEBHOOK_SECRET: 'whsec_local',
      CREEM_PRODUCT_MONTHLY: 'prod_live_month, prod_old_month',
      CREEM_PRODUCT_YEARLY: 'prod_live_year',
      REVENUECAT_PROVIDER: 'revenuecat',
      REVENUECAT_API_URL: base,
      REVENUECAT_API_KEY: 'sk_key',
      REVENUECAT_WEBHOOK_AUTH: 'Bearer hook',
    });
  });
  afterAll(() => t.close());

  it('sells the configured product, accepts its webhook and reads the store', async () => {
    const family = await newFamily(t);
    answer = () => ({ body: { id: 'ch_9', checkout_url: 'https://checkout.creem.example/ch_9' } });
    const web = await onWeb(t, family.owner);
    await web('post', `/families/${family.familyId}/billing/creem/checkout`, {
      period: 'month',
    }).expect(201);
    expect(seen.at(-1)!.body).toMatchObject({
      product_id: 'prod_live_month',
      metadata: { familyRef: family.billingRef },
    });

    // An earlier product that is still renewing counts too.
    const body = JSON.stringify({
      id: `evt_${randomUUID()}`,
      eventType: 'subscription.paid',
      created_at: Date.now(),
      object: subscription(family.billingRef, {
        product: 'prod_old_month',
        last_transaction: transaction,
      }),
    });
    await postWebhook(t, 'creem', {
      body,
      headers: { 'creem-signature': hmacHex('whsec_local', body) },
    }).expect(200);
    expect(await hasAccess(t, family.familyId)).toBe(true);
    // The local checkout is not part of a server with real providers.
    await request(t.server).get('/v1/billing/fake-checkout/ch_9').expect(404);

    const other = await newFamily(t);
    answer = () => ({ body: { subscriber: { subscriptions: {} } } });
    const { body: state } = await request(t.server)
      .post(`/v1/families/${other.familyId}/billing/store-sync`)
      .set(bearer(other.owner.token))
      .expect(200);
    expect(state.state).toBe('none');
  });
});
