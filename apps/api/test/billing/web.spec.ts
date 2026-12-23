import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BillingHooks } from '../../src/features/billing/hooks.service.js';
import { BillingJobs } from '../../src/features/billing/jobs.js';
import { ApiError } from '../../src/core/http/errors.js';
import { MembershipEnded } from '../../src/core/registries/registries.js';
import { type TestApp } from '../helpers/app.js';
import { bearer, fakeMail, resetLimits } from '../helpers/auth.js';
import {
  creem,
  creemOf,
  DAY,
  entitlement,
  hasAccess,
  HOUR,
  iso,
  letters,
  newFamily,
  noticeKinds,
  onWeb,
  secondChild,
  startBilling,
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
afterEach(() => vi.restoreAllMocks());

const jobs = () => t.app.get(BillingJobs);
const context = () => ({ id: 'x', attempt: 1, signal: new AbortController().signal });
const F = (family: Billed) => `/families/${family.familyId}`;

async function startCheckout(family: Billed, period = 'month'): Promise<string> {
  const web = await onWeb(t, family.owner);
  const { body } = await web('post', `${F(family)}/billing/creem/checkout`, { period }).expect(201);
  return (body.url as string).split('/').at(-1)!;
}

/** A family with a subscription paid by its owner through the local checkout. */
async function subscribed(period = 'month') {
  const family = await newFamily(t);
  const checkoutId = await startCheckout(family, period);
  await request(t.server).post(`/v1/billing/fake-checkout/${checkoutId}`).expect(303);
  const [row] = await subscriptions(t, family.familyId);
  return { family, subscriptionId: row!.externalSubscriptionId };
}

const view = async (family: Billed, person = family.owner) =>
  (await (await onWeb(t, person))('get', `${F(family)}/billing`).expect(200)).body;

describe('price list', () => {
  it('is served to the website and refused to an app', async () => {
    const { body } = await request(t.server).get('/v1/billing/plans').expect(200);
    expect(body).toEqual({
      currency: 'USD',
      trialDays: 0,
      plans: [
        { period: 'month', amount: 399 },
        { period: 'year', amount: 2900 },
      ],
    });
    const family = await newFamily(t);
    await request(t.server).get('/v1/billing/plans').set(bearer(family.owner.token)).expect(403);
  });
});

describe('checkout', () => {
  it('can be paid locally and gives the family the plan', async () => {
    const family = await newFamily(t);
    expect(await view(family)).toMatchObject({ plan: 'free', canSubscribe: true });
    const checkoutId = await startCheckout(family);
    const page = await request(t.server)
      .get(`/v1/billing/fake-checkout/${checkoutId}`)
      .expect(200)
      .expect('Content-Type', /text\/html/);
    expect(page.text).toContain('<form method="post">');
    const paid = await request(t.server)
      .post(`/v1/billing/fake-checkout/${checkoutId}`)
      .expect(303);
    expect(paid.headers.location).toContain(
      `/uk/account?checkout=return&familyId=${family.familyId}`,
    );
    // Paying twice changes nothing.
    await request(t.server).post(`/v1/billing/fake-checkout/${checkoutId}`).expect(303);
    expect(await view(family)).toMatchObject({
      plan: 'family',
      canSubscribe: false,
      multipleSubscriptions: false,
      subscriptions: [
        { source: 'web', period: 'month', status: 'ACTIVE', isPayer: true, cancelPending: false },
      ],
    });
    expect(await view(family, family.parent)).toMatchObject({
      subscriptions: [{ isPayer: false }],
    });
    const intents = await t.prisma.billingIntent.findMany({
      where: { familyId: family.familyId },
    });
    expect(intents).toHaveLength(1);
    expect(intents[0]!.resolvedAt).not.toBeNull();
  });

  it('refuses a price or a product named by the client', async () => {
    const family = await newFamily(t);
    const web = await onWeb(t, family.owner);
    for (const body of [
      { period: 'month', price: 1 },
      { period: 'month', currency: 'UAH' },
      { period: 'month', productId: 'prod_free' },
      { period: 'week' },
    ]) {
      await web('post', `${F(family)}/billing/creem/checkout`, body).expect(400);
    }
  });

  it('refuses a second purchase while the plan is active', async () => {
    const { family } = await subscribed();
    const web = await onWeb(t, family.parent);
    const { body } = await web('post', `${F(family)}/billing/creem/checkout`, {
      period: 'year',
    }).expect(409);
    expect(body.error.code).toBe('ALREADY_SUBSCRIBED');
  });

  it('hands out the same open session again instead of a second one', async () => {
    const family = await newFamily(t);
    const first = await startCheckout(family);
    expect(await startCheckout(family)).toBe(first);
    expect(await startCheckout(family, 'year')).not.toBe(first);
  });

  it('creates one session when two parents click at once', async () => {
    const family = await newFamily(t);
    const create = vi.spyOn(creemOf(t), 'createCheckout');
    const owner = await onWeb(t, family.owner);
    const parent = await onWeb(t, family.parent);
    const answers = await Promise.all(
      [owner, parent].map((web) =>
        web('post', `${F(family)}/billing/creem/checkout`, { period: 'month' }),
      ),
    );
    const statuses = answers.map((a) => a.status).sort();
    expect([
      [201, 201],
      [201, 409],
    ]).toContainEqual(statuses);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('can be retried after the provider failed', async () => {
    const family = await newFamily(t);
    vi.spyOn(creemOf(t), 'createCheckout').mockRejectedValueOnce(
      new ApiError('PROVIDER_UNAVAILABLE'),
    );
    const web = await onWeb(t, family.owner);
    await web('post', `${F(family)}/billing/creem/checkout`, { period: 'month' }).expect(502);
    await web('post', `${F(family)}/billing/creem/checkout`, { period: 'month' }).expect(201);
  });
});

describe('paid but without access', () => {
  it.each(['sync', 'the daily job'])(
    'is repaired by %s when every webhook was lost',
    async (by) => {
      const family = await newFamily(t);
      const checkoutId = await startCheckout(family);
      creemOf(t).completeCheckout(checkoutId);
      expect(await hasAccess(t, family.familyId)).toBe(false);
      if (by === 'sync') {
        const web = await onWeb(t, family.owner);
        await web('post', `${F(family)}/billing/creem/sync`).expect(200);
      } else {
        await jobs().reconcile({}, context());
      }
      expect(await hasAccess(t, family.familyId)).toBe(true);
    },
  );

  it('keeps access over the renewal moment while webhooks are late', async () => {
    const family = await newFamily(t);
    await creem(t, 'subscription.paid', webSubscription(family, { start: -30 * DAY, end: -HOUR }));
    expect(await hasAccess(t, family.familyId)).toBe(true);
    const late = await newFamily(t);
    await creem(t, 'subscription.paid', webSubscription(late, { start: -34 * DAY, end: -4 * DAY }));
    expect(await hasAccess(t, late.familyId)).toBe(false);
  });

  it('learns about a lost renewal from the provider', async () => {
    const family = await newFamily(t);
    const old = webSubscription(family, { start: -40 * DAY, end: -10 * DAY });
    await creem(t, 'subscription.paid', old);
    webSubscription(family, {
      id: old.id,
      end: 20 * DAY,
      updated_at: iso(Date.now() + 1000),
    });
    await jobs().reconcile({}, context());
    const found = await entitlement(t, family.familyId);
    expect(found!.accessUntil!.getTime()).toBeGreaterThan(Date.now() + 19 * DAY);
  });
});

describe('access without payment', () => {
  it('is not given for an active status whose payment is not confirmed', async () => {
    const family = await newFamily(t);
    const found = webSubscription(family);
    found.last_transaction!.status = 'pending';
    await t.prisma.billingIntent.create({
      data: {
        id: randomUUID(),
        familyId: family.familyId,
        userId: family.owner.userId,
        provider: 'CREEM',
        externalCheckoutId: 'ch_unpaid',
      },
    });
    vi.spyOn(creemOf(t), 'getCheckout').mockResolvedValue({
      status: 'completed',
      productId: 'prod_fake_month',
      checkoutUrl: null,
      subscriptionId: found.id,
    });
    await jobs().reconcile({}, context());
    expect(await hasAccess(t, family.familyId)).toBe(false);
  });

  it('ends when the provider reports the payment as refunded and the webhook was lost', async () => {
    const family = await newFamily(t);
    const found = webSubscription(family);
    await creem(t, 'subscription.paid', found);
    webSubscription(family, {
      id: found.id,
      status: 'canceled',
      updated_at: iso(Date.now() + 1),
      last_transaction_id: found.last_transaction_id,
      last_transaction: { ...found.last_transaction!, status: 'refunded' },
    });
    await jobs().reconcile({}, context());
    expect(await hasAccess(t, family.familyId)).toBe(false);
  });
});

describe('cancel, resume and period', () => {
  it('cancels in the account at the end of the paid period, and resumes', async () => {
    const { family, subscriptionId } = await subscribed();
    const web = await onWeb(t, family.owner);
    const canceled = await web('post', `${F(family)}/billing/creem/cancel`).expect(200);
    expect(canceled.body).toMatchObject({
      plan: 'family',
      subscriptions: [{ status: 'CANCEL_SCHEDULED', cancelPending: false }],
    });
    expect(creemOf(t).subscriptions.get(subscriptionId)!.status).toBe('scheduled_cancel');
    // Again: nothing to do, nothing breaks.
    await web('post', `${F(family)}/billing/creem/cancel`).expect(200);
    const resumed = await web('post', `${F(family)}/billing/creem/resume`).expect(200);
    expect(resumed.body.subscriptions[0].status).toBe('ACTIVE');
    await web('post', `${F(family)}/billing/creem/resume`).expect(409);
    expect(await noticeKinds(t, family.parent.userId)).toContain('billing.canceled');
  });

  it('lets the other parent cancel but not spend the money of the payer', async () => {
    const { family } = await subscribed();
    const web = await onWeb(t, family.parent);
    await web('post', `${F(family)}/billing/creem/change-period`, { period: 'year' }).expect(403);
    await web('post', `${F(family)}/billing/creem/portal`).expect(403);
    await web('post', `${F(family)}/billing/creem/cancel`).expect(200);
    await web('post', `${F(family)}/billing/creem/resume`).expect(403);
    const owner = await onWeb(t, family.owner);
    const { body } = await owner('post', `${F(family)}/billing/creem/portal`).expect(200);
    expect(body.url).toContain('portal=cust_');
  });

  it('keeps asking until the provider confirms, and tells the page meanwhile', async () => {
    const { family, subscriptionId } = await subscribed();
    const fail = vi
      .spyOn(creemOf(t), 'cancelSubscription')
      .mockRejectedValue(new ApiError('PROVIDER_UNAVAILABLE'));
    const web = await onWeb(t, family.owner);
    const { body } = await web('post', `${F(family)}/billing/creem/cancel`).expect(200);
    expect(body.subscriptions[0]).toMatchObject({ status: 'ACTIVE', cancelPending: true });
    await jobs().cancel({}, context());
    const row = await t.prisma.externalCancellation.findFirstOrThrow({
      where: { externalSubscriptionId: subscriptionId },
    });
    expect(row.attempts).toBe(2);
    fail.mockRestore();
    await jobs().cancel({}, context());
    expect(
      await t.prisma.externalCancellation.count({ where: { entityId: family.familyId } }),
    ).toBe(0);
    expect(creemOf(t).subscriptions.get(subscriptionId)!.status).toBe('scheduled_cancel');
    expect((await subscriptions(t, family.familyId))[0]!.status).toBe('CANCEL_SCHEDULED');
  });

  it('cancels at once when the payment is overdue, so that no retry can charge', async () => {
    const family = await newFamily(t);
    const found = webSubscription(family, { start: -40 * DAY, end: -10 * DAY });
    await creem(t, 'subscription.paid', found);
    creemOf(t).subscriptions.set(found.id, {
      ...found,
      status: 'past_due',
      updated_at: iso(Date.now() + 1000),
    });
    await creem(t, 'subscription.past_due', creemOf(t).subscriptions.get(found.id)!);
    const cancel = vi.spyOn(creemOf(t), 'cancelSubscription');
    const web = await onWeb(t, family.owner);
    await web('post', `${F(family)}/billing/creem/cancel`).expect(200);
    expect(cancel).toHaveBeenCalledWith(found.id, 'immediate');
    expect((await subscriptions(t, family.familyId))[0]!.status).toBe('ENDED');
  });

  it('changes to the yearly period once, however often it is asked', async () => {
    const { family, subscriptionId } = await subscribed();
    const change = vi.spyOn(creemOf(t), 'changeProduct');
    const web = await onWeb(t, family.owner);
    const answers = await Promise.all(
      [1, 2].map(() => web('post', `${F(family)}/billing/creem/change-period`, { period: 'year' })),
    );
    expect(answers.map((a) => a.status).sort()).toEqual([200, 429]);
    expect(change.mock.calls).toEqual([
      [subscriptionId, 'prod_fake_year', 'proration-charge-immediately'],
    ]);
    await resetLimits(t);
    await web('post', `${F(family)}/billing/creem/change-period`, { period: 'year' }).expect(200);
    expect(change).toHaveBeenCalledTimes(1);
  });

  it('stays consistent when a webhook, a sync and a cancel run at once', async () => {
    for (let round = 0; round < 5; round += 1) {
      const { family, subscriptionId } = await subscribed();
      await resetLimits(t);
      const web = await onWeb(t, family.owner);
      const before = { ...creemOf(t).subscriptions.get(subscriptionId)! };
      await Promise.all([
        creem(t, 'subscription.paid', before),
        web('post', `${F(family)}/billing/creem/sync`).expect(200),
        web('post', `${F(family)}/billing/creem/cancel`).expect(200),
      ]);
      expect((await subscriptions(t, family.familyId)).map((s) => s.status)).toEqual([
        'CANCEL_SCHEDULED',
      ]);
      expect(await hasAccess(t, family.familyId)).toBe(true);
    }
  });
});

describe('a family that is deleted or left', () => {
  const inTransaction = (run: Parameters<TestApp['prisma']['$transaction']>[0]) =>
    t.prisma.$transaction(run);

  it('stops the charges of a deleted family, also after the purge', async () => {
    const { family, subscriptionId } = await subscribed();
    const fail = vi
      .spyOn(creemOf(t), 'cancelSubscription')
      .mockRejectedValue(new ApiError('PROVIDER_UNAVAILABLE'));
    await inTransaction((tx) => t.app.get(BillingHooks).cancelForDeletion(tx, family.familyId));
    await jobs().cancel({}, context());
    await t.prisma.family.update({ where: { id: family.familyId }, data: { status: 'PURGING' } });
    await t.prisma.subscription.deleteMany({ where: { familyId: family.familyId } });
    fail.mockRestore();
    await jobs().cancel({}, context());
    expect(creemOf(t).subscriptions.get(subscriptionId)!.status).toBe('scheduled_cancel');
    expect(
      await t.prisma.externalCancellation.count({ where: { entityId: family.familyId } }),
    ).toBe(0);
  });

  it('cancels again when a payment arrives for a family waiting for deletion', async () => {
    const family = await newFamily(t);
    const found = webSubscription(family);
    await t.prisma.family.update({
      where: { id: family.familyId },
      data: { status: 'DELETION_PENDING', deletionRequestedAt: new Date() },
    });
    await creem(t, 'subscription.paid', found);
    await jobs().cancel({}, context());
    expect(creemOf(t).subscriptions.get(found.id)!.status).toBe('scheduled_cancel');
    const web = await onWeb(t, family.owner);
    await web('post', `${F(family)}/billing/creem/resume`).expect(409);
  });

  it('keeps the subscription when the deletion is called off in time', async () => {
    const { family } = await subscribed();
    const hooks = t.app.get(BillingHooks);
    await inTransaction((tx) => hooks.cancelForDeletion(tx, family.familyId));
    await inTransaction((tx) => hooks.keepAfterAll(tx, family.familyId));
    await jobs().cancel({}, context());
    expect((await subscriptions(t, family.familyId))[0]!.status).toBe('ACTIVE');
  });

  it('keeps the plan when the payer leaves and writes to the payer how to cancel', async () => {
    const { family } = await subscribed();
    await t.app.get(MembershipEnded).run(t.prisma as never, {
      familyId: family.familyId,
      membershipId: family.owner.membershipId!,
      userId: family.owner.userId,
      role: 'PARENT',
    });
    const sent = await letters(t, family.owner.email);
    expect(sent.some((m) => m.includes('продовжує списуватися'))).toBe(true);
    expect(await hasAccess(t, family.familyId)).toBe(true);
  });

  it('writes no letter for a user that no longer exists', async () => {
    const before = fakeMail(t).messages.length;
    await jobs().send({ userId: randomUUID(), mail: 'ended', source: 'web' });
    expect(fakeMail(t).messages).toHaveLength(before);
  });
});

describe('active child', () => {
  const choose = async (family: Billed, childId: string, person = family.owner) =>
    request(t.server)
      .put(`/v1${F(family)}/active-child`)
      .set(bearer(person.token))
      .send({ childId });

  it('lets the owner change once for free and then every thirty days', async () => {
    const family = await newFamily(t);
    const second = await secondChild(family);
    expect((await choose(family, second, family.parent)).status).toBe(403);
    // The child that is already active costs nothing.
    expect((await choose(family, family.childId)).body.activeChildChangeableAt).toBeNull();
    const first = await choose(family, second);
    expect(first.body.activeChildId).toBe(second);
    expect(Date.parse(first.body.activeChildChangeableAt)).toBeGreaterThan(Date.now() + 29 * DAY);
    const again = await choose(family, family.childId);
    expect(again.status).toBe(409);
    expect(again.body.error.fields).toEqual([{ path: 'childId', code: 'limit_reached' }]);
    await t.prisma.family.update({
      where: { id: family.familyId },
      data: { activeChildChangedAt: new Date(Date.now() - 31 * DAY) },
    });
    expect((await choose(family, family.childId)).status).toBe(200);
    expect((await choose(family, randomUUID())).status).toBe(404);
  });
});
