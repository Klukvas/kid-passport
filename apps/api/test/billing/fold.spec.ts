import { describe, expect, it } from 'vitest';
import { fromCreem, fromRevenueCat, type NewEvent } from '../../src/features/billing/events.js';
import {
  BIND,
  fold,
  RENEWAL_GRACE_MS,
  type FamilyShare,
  type FoldEvent,
  type Provider,
} from '../../src/features/billing/fold.js';

const DAY = 86_400_000;
const T0 = Date.parse('2026-03-01T00:00:00Z');
const at = (days: number) => T0 + days * DAY;
const date = (days: number) => new Date(at(days));
const products = { MONTH: ['prod_month'], YEAR: ['prod_year'] };

const bind = (familyId: string, from = 0): FoldEvent => ({
  externalEventId: `bind:${familyId}:${from}`,
  type: BIND,
  occurredAt: new Date(T0),
  externalTransactionId: null,
  payload: { familyId, from: new Date(from).toISOString(), userId: 'payer' },
});

/** The documented shape of a subscription object, with the fields the server keeps. */
function subscription(options: {
  status?: string;
  updated: number;
  start: number;
  end: number;
  tx?: string;
  product?: string;
}) {
  const { status = 'active', updated, start, end, tx = 'tran_1', product = 'prod_month' } = options;
  return {
    id: 'sub_1',
    object: 'subscription',
    product: { id: product, object: 'product', price: 1000, currency: 'EUR' },
    customer: { id: 'cust_1', email: 'customer@emaildomain', name: 'Tester Test' },
    status,
    last_transaction_id: tx,
    last_transaction: {
      id: tx,
      status: 'paid',
      amount: 1000,
      amount_paid: 1210,
      currency: 'EUR',
      period_start: at(start),
      period_end: at(end),
    },
    current_period_start_date: new Date(at(start)).toISOString(),
    current_period_end_date: new Date(at(end)).toISOString(),
    updated_at: new Date(at(updated)).toISOString(),
    metadata: { familyRef: 'ref' },
    mode: 'prod',
  };
}

let ids = 0;
const creem = (type: string, object: object, created = 0): NewEvent =>
  fromCreem({ id: `evt_${++ids}`, eventType: type, created_at: at(created), object }, products)!
    .event;

const refund = (tx: string, when: number, amount = 1210): NewEvent =>
  creem(
    'refund.created',
    {
      id: 'ref_1',
      object: 'refund',
      status: 'succeeded',
      refund_amount: amount,
      transaction: { id: tx, amount: 1000, amount_paid: 1210, status: 'refunded' },
      subscription: { id: 'sub_1' },
      created_at: at(when),
      mode: 'prod',
    },
    when,
  );

const partial = (tx: string): NewEvent =>
  creem('refund.created', {
    status: 'succeeded',
    refund_amount: 100,
    transaction: { id: tx, amount: 1000, amount_paid: 1210, status: 'partially_refunded' },
    subscription: { id: 'sub_1' },
  });

let time = 0;
const rc = (type: string, fields: Record<string, unknown> = {}): NewEvent =>
  fromRevenueCat(
    {
      id: `rc_${++ids}`,
      type,
      event_timestamp_ms: at(0) + ++time,
      product_id: 'family_month',
      entitlement_ids: ['family'],
      purchased_at_ms: at(0),
      expiration_at_ms: at(30),
      transaction_id: 't1',
      store: 'APP_STORE',
      ...fields,
    } as never,
    'payer',
  );

const stored = (event: NewEvent | FoldEvent): FoldEvent => event as FoldEvent;
const run = (events: (NewEvent | FoldEvent)[], provider: Provider = 'CREEM') =>
  fold(provider, events.map(stored));
const only = (events: (NewEvent | FoldEvent)[], provider: Provider = 'CREEM'): FamilyShare => {
  const shares = run([bind('a'), ...events], provider);
  expect(shares).toHaveLength(1);
  return shares[0]!;
};

function* permutations<T>(items: T[]): Generator<T[]> {
  if (items.length < 2) return yield items;
  for (const [i, item] of items.entries()) {
    for (const rest of permutations(items.filter((_, j) => j !== i))) yield [item, ...rest];
  }
}

const first = () => subscription({ updated: 0, start: 0, end: 30 });
const renewed = () => subscription({ updated: 30, start: 30, end: 60, tx: 'tran_2' });

describe('Creem events', () => {
  const paid = () => creem('subscription.paid', first());

  it.each([
    ['paid', 'ACTIVE', at(30) + RENEWAL_GRACE_MS, []],
    ['scheduled_cancel', 'CANCEL_SCHEDULED', at(30), ['subscription.scheduled_cancel']],
    ['past_due', 'PAST_DUE', at(37), ['subscription.past_due']],
    ['unpaid', 'PAUSED', at(30), ['subscription.unpaid']],
    ['paused', 'PAUSED', at(30), ['subscription.paused']],
    ['expired', 'PAUSED', at(30), ['subscription.expired']],
    ['canceled', 'ENDED', at(30), ['subscription.canceled']],
  ])('%s gives %s and access until the paid moment', (_, status, until, later) => {
    const events = [paid()];
    for (const type of later) {
      events.push(creem(type, subscription({ status: 'x', updated: 1, start: 0, end: 30 })));
    }
    expect(only(events)).toMatchObject({ status, accessUntil: new Date(until), familyId: 'a' });
  });

  it('gives nothing for active, update or checkout without a payment', () => {
    expect(only([creem('subscription.active', first())]).accessUntil).toBeNull();
    expect(only([creem('subscription.update', first())]).accessUntil).toBeNull();
    const checkout = creem('checkout.completed', {
      id: 'ch_1',
      object: 'checkout',
      subscription: { id: 'sub_1', status: 'active' },
      metadata: { familyRef: 'ref' },
    });
    expect(run([bind('a'), checkout])).toEqual([]);
  });

  it('lets a later paid event restore a paused subscription', () => {
    const paused = creem('subscription.expired', subscription({ updated: 30, start: 0, end: 30 }));
    const events = [
      paid(),
      paused,
      creem('subscription.paid', { ...renewed(), updated_at: new Date(at(31)).toISOString() }),
    ];
    expect(only(events)).toMatchObject({ status: 'ACTIVE', currentPeriodEnd: date(60) });
  });

  it('takes the period of the last paid transaction, not the largest one', () => {
    const yearly = creem(
      'subscription.paid',
      subscription({ updated: 0, start: 0, end: 365, product: 'prod_year' }),
    );
    const monthly = creem('subscription.paid', renewed());
    expect(only([yearly, monthly])).toMatchObject({
      currentPeriodEnd: date(60),
      period: 'MONTH',
    });
  });

  it('keeps the paid period when the product changes without a payment', () => {
    const changed = creem('subscription.update', {
      ...first(),
      product: 'prod_year',
      updated_at: new Date(at(2)).toISOString(),
    });
    expect(only([paid(), changed])).toMatchObject({ currentPeriodEnd: date(30), period: 'MONTH' });
  });

  it('gives a trial until its end and no longer', () => {
    const trial = creem('subscription.trialing', {
      ...subscription({ status: 'trialing', updated: 0, start: 0, end: 7 }),
      last_transaction: undefined,
      last_transaction_id: undefined,
    });
    expect(only([trial])).toMatchObject({ status: 'ACTIVE', accessUntil: date(7) });
  });

  it('ends access at a full refund, without the margin, and ignores a partial one', () => {
    expect(only([paid(), refund('tran_1', 3)])).toMatchObject({
      refunded: true,
      accessUntil: date(3),
      currentPeriodEnd: null,
    });
    // Only the returned transaction is left out; the earlier period stays paid.
    const second = creem('subscription.paid', renewed());
    expect(only([paid(), second, refund('tran_2', 40)])).toMatchObject({
      accessUntil: date(30),
      currentPeriodEnd: date(30),
    });
    expect(only([paid(), partial('tran_1')]).accessUntil).toEqual(
      new Date(at(30) + RENEWAL_GRACE_MS),
    );
  });

  it('treats a dispute like a full refund', () => {
    const dispute = creem('dispute.created', {
      id: 'disp_1',
      transaction: { id: 'tran_1', status: 'chargeback', subscription: 'sub_1' },
      subscription: { id: 'sub_1' },
      created_at: at(5),
    });
    expect(only([paid(), dispute]).accessUntil).toEqual(date(5));
  });

  it('keeps the order of a resent old event by the state it carries', () => {
    const cancel = creem(
      'subscription.scheduled_cancel',
      subscription({ status: 'scheduled_cancel', updated: 5, start: 0, end: 30 }),
    );
    // Sent again weeks later: new id and created_at, the same object.
    const resent = creem('subscription.paid', first(), 20);
    expect(only([cancel, resent]).status).toBe('CANCEL_SCHEDULED');
  });

  it('gives one state for every order and repetition of a whole history', () => {
    const history = [
      paid(),
      creem('subscription.paid', renewed()),
      creem('subscription.scheduled_cancel', {
        ...renewed(),
        status: 'scheduled_cancel',
        updated_at: new Date(at(35)).toISOString(),
      }),
      creem('subscription.canceled', {
        ...renewed(),
        status: 'canceled',
        updated_at: new Date(at(60)).toISOString(),
      }),
      refund('tran_2', 61),
      bind('a'),
    ];
    const expected = run(history);
    expect(expected[0]).toMatchObject({ status: 'ENDED', accessUntil: date(30), refunded: true });
    let orders = 0;
    for (const order of permutations(history)) {
      expect(run([...order, ...order.slice(0, 3)])).toEqual(expected);
      orders += 1;
    }
    expect(orders).toBe(720);
  });
});

describe('store events', () => {
  const bought = () => rc('INITIAL_PURCHASE');
  const share = (...events: NewEvent[]) => only(events, 'REVENUECAT');

  it('follows purchase, cancellation, billing problem and expiry', () => {
    const purchase = bought();
    expect(share(purchase)).toMatchObject({ status: 'ACTIVE' });
    const cancel = rc('CANCELLATION', { cancel_reason: 'UNSUBSCRIBE' });
    expect(share(purchase, cancel)).toMatchObject({
      status: 'CANCEL_SCHEDULED',
      accessUntil: date(30),
    });
    const back = rc('UNCANCELLATION');
    expect(share(purchase, cancel, back).status).toBe('ACTIVE');
    const issue = rc('BILLING_ISSUE', { grace_period_expiration_at_ms: at(46) });
    expect(share(purchase, issue)).toMatchObject({ status: 'PAST_DUE', accessUntil: date(46) });
    expect(share(purchase, rc('CANCELLATION', { cancel_reason: 'BILLING_ERROR' }))).toMatchObject({
      status: 'PAST_DUE',
      accessUntil: date(30),
    });
    expect(share(purchase, rc('EXPIRATION'))).toMatchObject({
      status: 'ENDED',
      accessUntil: date(30),
    });
    // Revoked early: never later than the expiry the store reports.
    expect(share(purchase, rc('EXPIRATION', { expiration_at_ms: at(10) })).accessUntil).toEqual(
      date(10),
    );
    expect(
      share(purchase, rc('SUBSCRIPTION_EXTENDED', { expiration_at_ms: at(44) })),
    ).toMatchObject({ currentPeriodEnd: date(44), status: 'ACTIVE' });
    expect(share(purchase, rc('PRODUCT_CHANGE', { product_id: 'family_year' })).period).toBe(
      'MONTH',
    );
  });

  it('takes a refund back when the store reverses it', () => {
    const purchase = bought();
    const refunded = rc('CANCELLATION', { cancel_reason: 'CUSTOMER_SUPPORT' });
    expect(share(purchase, refunded)).toMatchObject({ refunded: true, currentPeriodEnd: null });
    const reversed = rc('REFUND_REVERSED');
    expect(share(purchase, refunded, reversed)).toMatchObject({
      refunded: false,
      currentPeriodEnd: date(30),
    });
    for (const order of permutations([purchase, refunded, reversed])) {
      expect(share(...order).refunded).toBe(false);
    }
  });

  it('gives one state for every order of a history', () => {
    const history = [
      bought(),
      rc('RENEWAL', { transaction_id: 't2', purchased_at_ms: at(30), expiration_at_ms: at(60) }),
      rc('CANCELLATION', { transaction_id: 't2', cancel_reason: 'UNSUBSCRIBE' }),
      rc('BILLING_ISSUE', { transaction_id: 't2', expiration_at_ms: at(60) }),
      rc('EXPIRATION', { transaction_id: 't2', expiration_at_ms: at(60) }),
    ];
    const expected = run([bind('a'), ...history], 'REVENUECAT');
    expect(expected[0]).toMatchObject({ status: 'ENDED', accessUntil: date(60) });
    for (const order of permutations(history)) {
      expect(run([...order, bind('a'), ...order], 'REVENUECAT')).toEqual(expected);
    }
  });

  it('splits the periods between families at a rebinding', () => {
    const renewal = rc('RENEWAL', {
      transaction_id: 't2',
      purchased_at_ms: at(30),
      expiration_at_ms: at(60),
    });
    const shares = run([bind('a'), bind('b', at(10)), bought(), renewal], 'REVENUECAT');
    expect(shares).toMatchObject([
      { familyId: 'a', status: 'ENDED', accessUntil: date(30) },
      { familyId: 'b', status: 'ACTIVE', currentPeriodEnd: date(60) },
    ]);
    // Before its first renewal the new family has nothing.
    expect(run([bind('a'), bind('b', at(10)), bought()], 'REVENUECAT')).toMatchObject([
      { familyId: 'a', currentPeriodEnd: date(30) },
    ]);
  });

  it('leaves out products, types and users that are not ours', () => {
    expect(rc('INITIAL_PURCHASE', { product_id: 'coins' }).ignoredReason).toBe('unknown_product');
    expect(rc('INITIAL_PURCHASE', { entitlement_ids: ['other'] }).ignoredReason).toBe(
      'unknown_product',
    );
    expect(rc('SOMETHING_NEW').ignoredReason).toBe('unhandled_type');
    expect(creem('subscription.paid', { ...first(), product: 'prod_x' }).ignoredReason).toBe(
      'unknown_product',
    );
    expect(creem('credits.granted', {}).ignoredReason).toBe('unhandled_type');
    expect(creem('subscription.paid', { ...first(), mode: 'test' }).sandbox).toBe(true);
  });

  it('keeps no personal data of a webhook body', () => {
    const event = creem('subscription.paid', first());
    expect(JSON.stringify(event)).not.toContain('emaildomain');
    expect(JSON.stringify(event)).not.toContain('Tester');
  });
});
