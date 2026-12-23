import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hmacHex } from '../../src/core/providers/webhook.js';
import { bearer } from '../helpers/auth.js';
import { testVariables } from '../helpers/env.js';
import { startApp, type TestApp } from '../helpers/app.js';
import {
  announce,
  creem,
  creemDelivery,
  creemOf,
  DAY,
  entitlement,
  hasAccess,
  letters,
  newFamily,
  noticeKinds,
  postWebhook,
  startBilling,
  store,
  storeEvent,
  storeOf,
  subscriptions,
  webSubscription,
} from './support.js';

let t: TestApp;
beforeAll(async () => {
  t = await startBilling();
});
afterAll(() => t.close());
beforeEach(async () => {
  await t.prisma.job.deleteMany();
});

describe('signatures', () => {
  it('refuses a forged, altered or unsigned Creem webhook and stores nothing', async () => {
    const family = await newFamily(t);
    const delivery = creemDelivery(t, 'subscription.paid', webSubscription(family));
    const forged = [
      { body: delivery.body, headers: {} },
      { body: delivery.body, headers: { 'creem-signature': '0'.repeat(64) } },
      { body: delivery.body, headers: { 'creem-signature': hmacHex('other', delivery.body) } },
      { body: `${delivery.body} `, headers: delivery.headers },
      {
        body: delivery.body.replace('prod_fake_month', 'prod_fake_year'),
        headers: delivery.headers,
      },
    ];
    for (const attempt of forged) await postWebhook(t, 'creem', attempt).expect(401);
    expect(await subscriptions(t, family.familyId)).toEqual([]);
    expect(await hasAccess(t, family.familyId)).toBe(false);
  });

  it('refuses a RevenueCat webhook with a wrong header, a wrong or a stale signature', async () => {
    const family = await newFamily(t);
    const rc = storeOf(t);
    const event = storeEvent(t, 'INITIAL_PURCHASE', family.owner.userId);
    const good = rc.sign(event, new Date());
    const attempts = [
      rc.sign(event, new Date(Date.now() - 301_000)),
      rc.sign(event, new Date(Date.now() + 301_000)),
      { body: good.body, headers: { ...good.headers, authorization: 'Bearer guess' } },
      { body: good.body, headers: { authorization: good.headers.authorization! } },
      { body: good.body.replace('family_month', 'family_year'), headers: good.headers },
    ];
    for (const attempt of attempts) await postWebhook(t, 'revenuecat', attempt).expect(401);
    expect(await subscriptions(t, family.familyId)).toEqual([]);
  });

  it('answers 400 to a signed body without the documented shape', async () => {
    const body = '{"nothing":true}';
    const headers = { 'creem-signature': hmacHex(creemOf(t).secret, body) };
    await postWebhook(t, 'creem', { body, headers }).expect(400);
  });

  it('counts a replayed delivery once', async () => {
    const family = await newFamily(t);
    const delivery = creemDelivery(t, 'subscription.paid', webSubscription(family));
    for (let i = 0; i < 3; i += 1) await postWebhook(t, 'creem', delivery).expect(200);
    const rows = await t.prisma.billingEvent.findMany({
      where: { type: 'subscription.paid', subjectRef: family.billingRef },
    });
    expect(rows).toHaveLength(1);
    expect(await noticeKinds(t, family.owner.userId)).toEqual(['billing.active']);
    const sent = await letters(t, family.owner.email);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('3,99');
  });

  it('cannot be replayed to bring back access after a refund or a cancellation', async () => {
    const family = await newFamily(t);
    const subscription = webSubscription(family);
    const paid = creemDelivery(t, 'subscription.paid', subscription);
    await postWebhook(t, 'creem', paid).expect(200);
    await creem(t, 'refund.created', {
      status: 'succeeded',
      refund_amount: 399,
      transaction: { ...subscription.last_transaction, status: 'refunded' },
      subscription: { id: subscription.id, metadata: subscription.metadata },
      created_at: Date.now(),
      mode: 'test',
    });
    expect(await hasAccess(t, family.familyId)).toBe(false);
    await postWebhook(t, 'creem', paid).expect(200);
    await creem(t, 'subscription.paid', subscription);
    expect(await hasAccess(t, family.familyId)).toBe(false);
    expect(await noticeKinds(t, family.owner.userId)).toContain('billing.refunded');
  });
});

describe('order and parallel delivery', () => {
  const history = (family: Awaited<ReturnType<typeof newFamily>>) => {
    const subscription = webSubscription(family);
    const canceled = {
      ...subscription,
      status: 'scheduled_cancel',
      updated_at: new Date(Date.now() + 60_000).toISOString(),
    };
    return [
      creemDelivery(t, 'checkout.completed', {
        id: `ch_${randomUUID()}`,
        object: 'checkout',
        subscription,
        metadata: subscription.metadata,
      }),
      creemDelivery(t, 'subscription.active', { ...subscription, metadata: {} }),
      creemDelivery(t, 'subscription.paid', subscription),
      creemDelivery(t, 'subscription.scheduled_cancel', canceled),
    ];
  };
  const stateOf = async (familyId: string) => ({
    subscriptions: (await subscriptions(t, familyId)).map(
      ({ status, accessUntil, currentPeriodEnd, period }) => ({
        status,
        period,
        access: !!accessUntil && accessUntil > new Date(),
        days: currentPeriodEnd && Math.round((currentPeriodEnd.getTime() - Date.now()) / DAY),
      }),
    ),
    double: (await entitlement(t, familyId))?.doubleSubscription,
  });
  const expected = {
    subscriptions: [{ status: 'CANCEL_SCHEDULED', period: 'MONTH', access: true, days: 30 }],
    double: false,
  };

  it('reaches one state for every order of delivery, with repeats', async () => {
    const orders = (items: number[]): number[][] =>
      items.length < 2
        ? [items]
        : items.flatMap((item) =>
            orders(items.filter((i) => i !== item)).map((rest) => [item, ...rest]),
          );
    for (const order of orders([0, 1, 2, 3])) {
      const family = await newFamily(t);
      const deliveries = history(family);
      for (const i of [...order, order[0]!]) {
        await postWebhook(t, 'creem', deliveries[i]!).expect(200);
      }
      expect(await stateOf(family.familyId), order.join()).toEqual(expected);
    }
    // No cancellation was queued for any of these families.
    expect(await t.prisma.externalCancellation.count()).toBe(0);
  });

  it('reaches the same state when everything arrives at once, twice', async () => {
    for (let round = 0; round < 5; round += 1) {
      const family = await newFamily(t);
      const deliveries = history(family);
      await Promise.all(
        [...deliveries, ...deliveries].map((d) => postWebhook(t, 'creem', d).expect(200)),
      );
      expect(await stateOf(family.familyId)).toEqual(expected);
    }
  });

  it('keeps both subscriptions of a family that arrive in parallel', async () => {
    const family = await newFamily(t);
    await announce(t, family.familyId, family.parent.userId);
    const web = creemDelivery(t, 'subscription.paid', webSubscription(family));
    const app = storeEvent(t, 'INITIAL_PURCHASE', family.parent.userId, { end: 90 * DAY });
    await Promise.all([postWebhook(t, 'creem', web).expect(200), store(t, app)]);
    const rows = await subscriptions(t, family.familyId);
    expect(rows).toHaveLength(2);
    const found = await entitlement(t, family.familyId);
    expect(found?.doubleSubscription).toBe(true);
    expect(found!.accessUntil!.getTime()).toBeGreaterThan(Date.now() + 80 * DAY);
  });

  it('reports a double subscription to every parent once and writes to the owner', async () => {
    const family = await newFamily(t);
    await creem(t, 'subscription.paid', webSubscription(family));
    await announce(t, family.familyId, family.parent.userId);
    await store(t, storeEvent(t, 'INITIAL_PURCHASE', family.parent.userId));
    await store(t, storeEvent(t, 'UNCANCELLATION', family.parent.userId));
    for (const person of [family.owner, family.parent]) {
      const kinds = await noticeKinds(t, person.userId);
      expect(kinds.filter((k) => k === 'billing.doubleSubscription')).toHaveLength(1);
    }
    const sent = await letters(t, family.owner.email);
    expect(sent.filter((m) => m.includes('дві підписки'))).toHaveLength(1);
    // Nothing is refunded or canceled by itself.
    expect(
      await t.prisma.externalCancellation.count({ where: { entityId: family.familyId } }),
    ).toBe(0);
    const { body } = await request(t.server)
      .get('/v1/me/entitlements')
      .set(bearer(family.parent.token))
      .expect(200);
    expect(body.families[0]).toMatchObject({ plan: 'family', multipleSubscriptions: true });
  });
});

describe('events that must not change anything', () => {
  it('stores unknown types and products and answers 200', async () => {
    const family = await newFamily(t);
    await creem(t, 'subscription.something_new', webSubscription(family));
    await creem(t, 'subscription.paid', webSubscription(family, { product: 'prod_other' }));
    await store(t, storeEvent(t, 'INITIAL_PURCHASE', family.owner.userId, { product_id: 'gems' }));
    await store(t, storeEvent(t, 'TEST', family.owner.userId));
    expect(await hasAccess(t, family.familyId)).toBe(false);
    const reasons = await t.prisma.billingEvent.findMany({
      where: { subjectRef: { in: [family.billingRef, family.owner.userId] } },
      select: { ignoredReason: true },
    });
    expect(reasons.map((r) => r.ignoredReason)).toEqual(
      expect.arrayContaining(['unknown_product', 'unhandled_type']),
    );
  });

  it('gives nothing for an unknown family or an unknown user', async () => {
    const stranger = { t, billingRef: randomUUID() };
    const subscription = webSubscription(stranger);
    await creem(t, 'subscription.paid', subscription);
    await store(t, storeEvent(t, 'INITIAL_PURCHASE', randomUUID()));
    await store(t, storeEvent(t, 'INITIAL_PURCHASE', '$RCAnonymousID:abc'));
    expect(
      await t.prisma.subscription.count({ where: { externalSubscriptionId: subscription.id } }),
    ).toBe(0);
    // Our reference, no family: the subscription is canceled so that it cannot renew.
    expect(
      await t.prisma.externalCancellation.count({
        where: { externalSubscriptionId: subscription.id },
      }),
    ).toBe(1);
  });

  it('gives no rights after a purge and stops further charges', async () => {
    const family = await newFamily(t);
    const subscription = webSubscription(family);
    await creem(t, 'subscription.paid', subscription);
    await t.prisma.family.update({ where: { id: family.familyId }, data: { status: 'PURGING' } });
    const before = await entitlement(t, family.familyId);
    await creem(
      t,
      'subscription.paid',
      webSubscription(family, {
        id: subscription.id,
        end: 60 * DAY,
        updated_at: new Date(Date.now() + 1000).toISOString(),
      }),
    );
    expect(await entitlement(t, family.familyId)).toEqual(before);
    expect(
      await t.prisma.externalCancellation.count({
        where: { externalSubscriptionId: subscription.id },
      }),
    ).toBe(1);
  });
});

describe('test-mode payments in production', () => {
  it('give nothing, except to the store review account', async () => {
    const review = randomUUID();
    const variables = testVariables('unused', {
      NODE_ENV: 'production',
      DATABASE_URL: undefined,
      PUBLIC_WEB_URL: 'https://kidpassport.test',
      TRUSTED_PROXIES: 'none',
      MAIL_PROVIDER: 'disabled',
      PUSH_PROVIDER: 'disabled',
      STORAGE_PROVIDER: 'fs',
      PARSER_PROVIDER: 'disabled',
      CREEM_PROVIDER: 'creem',
      CREEM_API_URL: 'http://127.0.0.1:1',
      CREEM_API_KEY: 'creem_live_7Qm2Kx9Lp4',
      CREEM_WEBHOOK_SECRET: 'whsec_9Vn3Tz8Hc1Rb',
      CREEM_PRODUCT_MONTHLY: 'prod_fake_month',
      CREEM_PRODUCT_YEARLY: 'prod_fake_year',
      REVENUECAT_PROVIDER: 'revenuecat',
      REVENUECAT_API_KEY: 'sk_4Hf8Qw2Ze6Yu',
      REVENUECAT_WEBHOOK_AUTH: 'Bearer 5Gd9Jk3Lm7Np',
      REVENUECAT_WEBHOOK_HMAC_SECRET: 'rcwh_2Xc6Vb8Nm4Qa',
      BILLING_SANDBOX_USER_IDS: review,
      SENTRY_DSN: undefined,
    });
    delete variables.DATABASE_URL;
    delete variables.MASTER_KEYS;
    delete variables.APP_HMAC_KEY;
    const production = await startApp({ variables });
    try {
      const family = await newFamily(production);
      const subscription = webSubscription({ t, billingRef: family.billingRef });
      const body = JSON.stringify({
        id: 'evt_test_mode',
        eventType: 'subscription.paid',
        created_at: Date.now(),
        object: subscription,
      });
      await postWebhook(production, 'creem', {
        body,
        headers: { 'creem-signature': hmacHex('whsec_9Vn3Tz8Hc1Rb', body) },
      }).expect(200);
      expect(await hasAccess(production, family.familyId)).toBe(false);

      const send = async (userId: string) => {
        const event = storeEvent(t, 'INITIAL_PURCHASE', userId, { environment: 'SANDBOX' });
        const raw = JSON.stringify({ api_version: '1.0', event });
        const time = Math.floor(Date.now() / 1000);
        await postWebhook(production, 'revenuecat', {
          body: raw,
          headers: {
            authorization: 'Bearer 5Gd9Jk3Lm7Np',
            'x-revenuecat-webhook-signature': `t=${time},v1=${hmacHex('rcwh_2Xc6Vb8Nm4Qa', `${time}.${raw}`)}`,
          },
        }).expect(200);
      };
      await send(family.owner.userId);
      expect(await hasAccess(production, family.familyId)).toBe(false);
      await production.prisma.user.create({
        data: { id: review, email: 'review@test.example' },
      });
      await production.prisma.membership.create({
        data: {
          id: randomUUID(),
          familyId: family.familyId,
          userId: review,
          role: 'PARENT',
        },
      });
      await send(review);
      expect(await hasAccess(production, family.familyId)).toBe(true);
      // The local checkout does not exist with a real provider.
      await request(production.server).get('/v1/billing/fake-checkout/x').expect(404);
    } finally {
      await production.close();
    }
  });
});
