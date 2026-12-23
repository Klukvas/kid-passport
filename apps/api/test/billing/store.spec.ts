import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { resources } from '@kp/shared';
import { BillingHooks } from '../../src/features/billing/hooks.service.js';
import { BillingJobs } from '../../src/features/billing/jobs.js';
import { type TestApp } from '../helpers/app.js';
import { bearer, resetLimits } from '../helpers/auth.js';
import { addMember } from '../helpers/factories.js';
import { createPerson, type Person } from '../helpers/family.js';
import {
  announce,
  creem,
  DAY,
  entitlement,
  hasAccess,
  holds,
  HOUR,
  newFamily,
  noticeKinds,
  startBilling,
  store,
  storeEvent,
  subscriptions,
  webSubscription,
  type Billed,
} from './support.js';

let t: TestApp;
beforeAll(async () => {
  t = await startBilling();
});
afterAll(() => t.close());
beforeEach(async () => {
  await t.prisma.job.deleteMany();
  await resetLimits(t);
});

const post = (family: Billed, person: Person, route: 'store-intent' | 'store-sync') =>
  request(t.server)
    .post(`/v1/families/${family.familyId}/billing/${route}`)
    .set(bearer(person.token));

const reconcile = () =>
  t.app
    .get(BillingJobs)
    .reconcile({}, { id: 'x', attempt: 1, signal: new AbortController().signal });

const days = (date: Date | null) => date && Math.round((date.getTime() - Date.now()) / DAY);

describe('purchase in the app', () => {
  it('names the App User ID and binds the purchase to the announced family', async () => {
    const mine = await newFamily(t);
    const other = await newFamily(t);
    await addMember(t.prisma, other.familyId, mine.owner.userId, 'PARENT');
    const { body } = await post(other, mine.owner, 'store-intent').expect(200);
    expect(body).toEqual({ appUserId: mine.owner.userId });
    await store(t, storeEvent(t, 'INITIAL_PURCHASE', mine.owner.userId));
    expect(await hasAccess(t, other.familyId)).toBe(true);
    expect(await hasAccess(t, mine.familyId)).toBe(false);
  });

  it('is refused while the family already has the plan, from either source', async () => {
    const family = await newFamily(t);
    await creem(t, 'subscription.paid', webSubscription(family));
    const { body } = await post(family, family.parent, 'store-intent').expect(409);
    expect(body.error.code).toBe('ALREADY_SUBSCRIBED');
  });

  it('gets access through sync before the webhook, without counting it twice', async () => {
    const family = await newFamily(t);
    const userId = family.owner.userId;
    holds(t, userId, { transactionId: 'rc_tx_one' });
    const { body } = await post(family, family.owner, 'store-sync').expect(200);
    expect(body).toMatchObject({ plan: 'family', state: 'active' });
    await store(t, storeEvent(t, 'INITIAL_PURCHASE', userId, { transaction_id: 'rc_tx_one' }));
    expect(await subscriptions(t, family.familyId)).toHaveLength(1);
    expect((await entitlement(t, family.familyId))!.doubleSubscription).toBe(false);
  });

  it('gives one state when two syncs run at once', async () => {
    for (let round = 0; round < 5; round += 1) {
      const family = await newFamily(t);
      holds(t, family.owner.userId, {});
      await Promise.all([
        post(family, family.owner, 'store-sync').expect(200),
        post(family, family.owner, 'store-sync').expect(200),
      ]);
      expect(await subscriptions(t, family.familyId)).toHaveLength(1);
      expect(await noticeKinds(t, family.owner.userId)).toEqual(['billing.active']);
    }
  });

  it('does not believe the client: nothing in the store, nothing given', async () => {
    const family = await newFamily(t);
    const { body } = await post(family, family.owner, 'store-sync').expect(200);
    expect(body).toEqual({ plan: 'free', accessUntil: null, state: 'none' });
  });

  it('finds the user among the original id and the aliases', async () => {
    const family = await newFamily(t);
    await store(
      t,
      storeEvent(t, 'INITIAL_PURCHASE', '$RCAnonymousID:1', {
        original_app_user_id: '$RCAnonymousID:1',
        aliases: ['$RCAnonymousID:1', family.owner.userId],
      }),
    );
    expect(await hasAccess(t, family.familyId)).toBe(true);
  });

  it('notices a lost expiry at the daily reconcile', async () => {
    const family = await newFamily(t);
    const userId = family.owner.userId;
    const tx = 'rc_tx_lost';
    await store(t, storeEvent(t, 'INITIAL_PURCHASE', userId, { transaction_id: tx }));
    holds(t, userId, { transactionId: tx, end: -HOUR });
    await reconcile();
    expect(await hasAccess(t, family.familyId)).toBe(false);
    expect((await subscriptions(t, family.familyId))[0]!.status).toBe('ENDED');
    // An unchanged state is not stored again.
    const count = () =>
      t.prisma.billingEvent.count({ where: { subjectRef: userId, type: 'reconcile' } });
    const before = await count();
    holds(t, userId, { transactionId: tx, end: -HOUR, purchasedAt: new Date(0) });
    await t.app.get(BillingJobs).send({ userId: randomUUID() });
    expect(await count()).toBe(before);
  });
});

describe('another family, another account', () => {
  it('stays with the first family while the payer is in it', async () => {
    const first = await newFamily(t);
    const second = await newFamily(t);
    const userId = first.owner.userId;
    await store(t, storeEvent(t, 'INITIAL_PURCHASE', userId, { transaction_id: 'rc_tx_a' }));
    await addMember(t.prisma, second.familyId, userId, 'PARENT');
    holds(t, userId, { transactionId: 'rc_tx_a' });
    const { body } = await post(second, first.owner, 'store-sync').expect(200);
    expect(body).toMatchObject({ plan: 'free', state: 'linked_elsewhere' });
  });

  it('moves with a payer who left, from the next payment on', async () => {
    const first = await newFamily(t);
    const second = await newFamily(t);
    const payer = await createPerson(t, { familyId: first.familyId, role: 'PARENT' });
    await announce(t, first.familyId, payer.userId);
    await store(
      t,
      storeEvent(t, 'INITIAL_PURCHASE', payer.userId, {
        start: -20 * DAY,
        end: 10 * DAY,
        transaction_id: 'rc_tx_1',
      }),
    );
    await t.prisma.membership.update({
      where: { id: payer.membershipId },
      data: { status: 'LEFT', endedAt: new Date(Date.now() - DAY) },
    });
    await addMember(t.prisma, second.familyId, payer.userId, 'PARENT');
    await announce(t, second.familyId, payer.userId);
    await store(
      t,
      storeEvent(t, 'RENEWAL', payer.userId, {
        start: 10 * DAY,
        end: 40 * DAY,
        transaction_id: 'rc_tx_2',
      }),
    );
    expect(days((await entitlement(t, first.familyId))!.accessUntil)).toBe(10);
    expect(days((await entitlement(t, second.familyId))!.accessUntil)).toBe(43);
    expect((await subscriptions(t, first.familyId))[0]!.status).toBe('ENDED');
  });

  it('gives a transferred purchase to the other family only from its next period', async () => {
    const first = await newFamily(t);
    const second = await newFamily(t);
    const from = first.owner.userId;
    const to = second.owner.userId;
    await store(t, storeEvent(t, 'INITIAL_PURCHASE', from, { transaction_id: 'rc_tx_m' }));
    holds(t, to, { transactionId: 'rc_tx_m', purchasedAt: new Date() });
    const transfer = storeEvent(t, 'TRANSFER', from, {
      app_user_id: undefined,
      transferred_from: [from],
      transferred_to: [to],
    });
    await store(t, transfer);
    await store(t, transfer);
    expect(days((await entitlement(t, first.familyId))!.accessUntil)).toBe(30);
    expect(await hasAccess(t, second.familyId)).toBe(false);
    await store(
      t,
      storeEvent(t, 'RENEWAL', to, { start: 30 * DAY, end: 60 * DAY, transaction_id: 'rc_tx_n' }),
    );
    expect(days((await entitlement(t, second.familyId))!.accessUntil)).toBe(63);
    expect(days((await entitlement(t, first.familyId))!.accessUntil)).toBe(30);
  });

  it('does not report a double subscription after a transfer inside one family', async () => {
    const family = await newFamily(t);
    const from = family.owner.userId;
    const to = family.parent.userId;
    await store(t, storeEvent(t, 'INITIAL_PURCHASE', from, { transaction_id: 'rc_tx_s' }));
    holds(t, to, { transactionId: 'rc_tx_s' });
    await store(
      t,
      storeEvent(t, 'TRANSFER', from, { transferred_from: [from], transferred_to: [to] }),
    );
    expect(await entitlement(t, family.familyId)).toMatchObject({ doubleSubscription: false });
    expect(await hasAccess(t, family.familyId)).toBe(true);
  });

  it('tells a new owner about two running subscriptions', async () => {
    const family = await newFamily(t);
    await creem(t, 'subscription.paid', webSubscription(family));
    await announce(t, family.familyId, family.parent.userId);
    await store(t, storeEvent(t, 'INITIAL_PURCHASE', family.parent.userId));
    await t.prisma.notice.deleteMany({ where: { userId: family.parent.userId } });
    await t.prisma.$transaction((tx) =>
      t.app.get(BillingHooks).ownershipChanged(tx, family.familyId, family.parent.userId),
    );
    expect(await noticeKinds(t, family.parent.userId)).toEqual(['billing.doubleSubscription']);
  });
});

describe('what an app receives', () => {
  const FORBIDDEN = /https?:|www\.|web\.test|price|amount|currency|usd|\$|399|2900|checkout|creem/i;

  it('holds no address of the website and no price, in any billing response', async () => {
    const family = await newFamily(t);
    const F = `/v1/families/${family.familyId}`;
    const call = (method: 'get' | 'post', path: string) =>
      request(t.server)[method](path).set(bearer(family.owner.token));
    holds(t, family.owner.userId, {});
    const responses = [
      await call('post', `${F}/billing/store-intent`),
      await call('post', `${F}/billing/store-sync`),
      await call('post', `${F}/billing/store-intent`),
      await call('get', '/v1/me/entitlements'),
      await call('get', '/v1/me/notices'),
      await call('get', '/v1/billing/plans'),
      await call('get', `${F}/billing`),
      ...(await Promise.all(
        ['checkout', 'portal', 'cancel', 'resume', 'change-period', 'sync'].map((route) =>
          call('post', `${F}/billing/creem/${route}`),
        ),
      )),
    ];
    for (const response of responses) {
      expect(response.text).not.toMatch(FORBIDDEN);
      expect(JSON.stringify(response.headers)).not.toMatch(/web\.test|location/i);
    }
  });

  it('has notices in every language that speak of no price and no website', () => {
    for (const locale of ['uk', 'pl', 'en'] as const) {
      const texts = JSON.stringify(resources[locale].billing);
      expect(Object.keys(resources[locale].billing.notices)).toEqual(
        Object.keys(resources.en.billing.notices),
      );
      expect(texts).not.toMatch(/https?:|сайт|site|stron|website|\$|USD|3[.,]99|\b29\b/i);
    }
  });
});
