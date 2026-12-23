import { type BillingPeriod, type SubscriptionStatus } from '../../generated/prisma/client.js';

/** The allow-listed part of a provider event that the projection needs. No names, no e-mail. */
export interface EventData {
  /** Creem `object.status`, or the status a reconcile derived. */
  status?: string;
  period?: BillingPeriod;
  customerId?: string;
  periodStart?: string;
  periodEnd?: string;
  /** Reconcile: the provider reports the transaction as paid. */
  paid?: boolean;
  trial?: boolean;
  graceUntil?: string;
  cancelReason?: string;
  /** The full amount of the transaction was returned or disputed. */
  refunded?: boolean;
  refundedAt?: string;
  amount?: number;
  currency?: string;
  /** `local.bind` only. */
  familyId?: string;
  from?: string;
  userId?: string;
}

export interface FoldEvent {
  externalEventId: string;
  type: string;
  occurredAt: Date;
  externalTransactionId: string | null;
  payload: EventData;
}

/** What one subscription gives to one family it was bound to. */
export interface FamilyShare {
  familyId: string;
  status: SubscriptionStatus;
  period: BillingPeriod | null;
  currentPeriodEnd: Date | null;
  accessUntil: Date | null;
  lastEventAt: Date;
  customerId: string | null;
  purchaserUserId: string | null;
  /** The latest transaction of the family was refunded. */
  refunded: boolean;
  /** Of the latest paid transaction, for mails. */
  amount: number | null;
  currency: string | null;
}

export type Provider = 'CREEM' | 'REVENUECAT';

export const BIND = 'local.bind';
export const RECONCILE = 'reconcile';

/** A late webhook must not interrupt a renewing subscription. */
export const RENEWAL_GRACE_MS = 72 * 3_600_000;
const CREEM_PAST_DUE_MS = 7 * 86_400_000;

const CREEM_STATUS: Record<string, SubscriptionStatus> = {
  active: 'ACTIVE',
  trialing: 'ACTIVE',
  scheduled_cancel: 'CANCEL_SCHEDULED',
  past_due: 'PAST_DUE',
  unpaid: 'PAUSED',
  paused: 'PAUSED',
  expired: 'PAUSED',
  canceled: 'ENDED',
};

/** Breaks ties between events of one moment: the later state of a subscription wins. */
const STATUS_RANK: Record<SubscriptionStatus, number> = {
  ACTIVE: 1,
  CANCEL_SCHEDULED: 2,
  PAST_DUE: 3,
  PAUSED: 3,
  ENDED: 5,
};

interface Snapshot {
  status: SubscriptionStatus;
  rank: number;
}

function snapshotOf(provider: Provider, event: FoldEvent): Snapshot | null {
  const { type, payload } = event;
  const of = (status: SubscriptionStatus | undefined, rank?: number): Snapshot | null =>
    status ? { status, rank: rank ?? STATUS_RANK[status] } : null;
  const reported = payload.status === undefined ? undefined : CREEM_STATUS[payload.status];

  if (type === RECONCILE) return of(payload.status as SubscriptionStatus);
  if (provider === 'CREEM') {
    switch (type) {
      case 'subscription.paid':
      case 'subscription.trialing':
        return of('ACTIVE');
      case 'subscription.active':
      case 'subscription.update':
        return of(reported, 0);
      case 'subscription.scheduled_cancel':
        return of('CANCEL_SCHEDULED');
      case 'subscription.past_due':
        return of('PAST_DUE');
      case 'subscription.unpaid':
      case 'subscription.paused':
        return of('PAUSED');
      case 'subscription.expired':
        return of('PAUSED', 4);
      case 'subscription.canceled':
        return of('ENDED');
      default:
        return null;
    }
  }
  switch (type) {
    case 'INITIAL_PURCHASE':
    case 'RENEWAL':
    case 'SUBSCRIPTION_EXTENDED':
      return of('ACTIVE', 1);
    case 'UNCANCELLATION':
      return of('ACTIVE', 2);
    case 'CANCELLATION':
      // A refund says nothing about the renewal; the status stays what it was.
      if (payload.refunded) return null;
      return payload.cancelReason === 'BILLING_ERROR'
        ? of('PAST_DUE', 3)
        : of('CANCEL_SCHEDULED', 3);
    case 'BILLING_ISSUE':
      return of('PAST_DUE', 4);
    case 'SUBSCRIPTION_PAUSED':
      return of('PAUSED', 4);
    case 'EXPIRATION':
      return of('ENDED', 5);
    default:
      return null;
  }
}

export interface Transaction {
  id: string;
  /** When it was paid for, which decides the family it belongs to. */
  start: Date;
  order: FoldEvent;
  end: Date;
  trial: boolean;
  period: BillingPeriod | null;
  amount: number | null;
  currency: string | null;
}

export function paidBy(provider: Provider, event: FoldEvent): Transaction | null {
  const { type, payload } = event;
  const pays =
    type === RECONCILE
      ? payload.paid === true
      : provider === 'CREEM'
        ? type === 'subscription.paid' || type === 'subscription.trialing'
        : type === 'INITIAL_PURCHASE' || type === 'RENEWAL' || type === 'SUBSCRIPTION_EXTENDED';
  if (!pays || !payload.periodEnd) return null;
  const trial = payload.trial === true || type === 'subscription.trialing';
  return {
    id: event.externalTransactionId ?? `${trial ? 'trial' : 'period'}:${payload.periodEnd}`,
    start: payload.periodStart ? new Date(payload.periodStart) : event.occurredAt,
    order: event,
    end: new Date(payload.periodEnd),
    trial,
    period: payload.period ?? null,
    amount: payload.amount ?? null,
    currency: payload.currency ?? null,
  };
}

function compare(a: FoldEvent, b: FoldEvent, rankA = 0, rankB = 0): number {
  return (
    a.occurredAt.getTime() - b.occurredAt.getTime() ||
    rankA - rankB ||
    (a.externalEventId < b.externalEventId ? -1 : a.externalEventId > b.externalEventId ? 1 : 0)
  );
}

/**
 * The state of one subscription from the set of its events. A pure function of the set: neither
 * the order of arrival nor a repeated delivery can change the result.
 */
export function fold(provider: Provider, events: readonly FoldEvent[]): FamilyShare[] {
  const binds = events
    .filter((e) => e.type === BIND && e.payload.familyId)
    .sort((a, b) => Date.parse(a.payload.from!) - Date.parse(b.payload.from!) || compare(a, b));
  const first = binds[0];
  if (!first) return [];
  // Undefined before the first binding: a transferred purchase counts from its next period only.
  const bindFor = (moment: Date) =>
    binds.findLast((bind) => Date.parse(bind.payload.from!) <= moment.getTime());

  const transactions = new Map<string, Transaction>();
  const refunds = new Map<string, { event: FoldEvent; refunded: boolean }>();
  let snapshot: (Snapshot & { event: FoldEvent }) | undefined;
  let customerId: { event: FoldEvent; value: string } | undefined;

  for (const event of events) {
    if (event.type === BIND) continue;
    const paid = paidBy(provider, event);
    if (paid) {
      const known = transactions.get(paid.id);
      if (!known || compare(known.order, event) < 0) {
        transactions.set(paid.id, { ...paid, amount: paid.amount ?? known?.amount ?? null });
      }
    }
    const reversed = event.type === 'REFUND_REVERSED';
    if ((event.payload.refunded || reversed) && event.externalTransactionId) {
      const known = refunds.get(event.externalTransactionId);
      if (!known || compare(known.event, event, +!known.refunded, +reversed) < 0) {
        refunds.set(event.externalTransactionId, { event, refunded: !reversed });
      }
    }
    const state = snapshotOf(provider, event);
    if (state && (!snapshot || compare(snapshot.event, event, snapshot.rank, state.rank) < 0)) {
      snapshot = { ...state, event };
    }
    const { customerId: value } = event.payload;
    if (value && (!customerId || compare(customerId.event, event) < 0)) {
      customerId = { event, value };
    }
  }
  if (!snapshot) return [];

  const all = [...transactions.values()].sort((a, b) => compare(a.order, b.order));
  const latest = all.reduce<Transaction | undefined>(
    (found, tx) => (!found || tx.start > found.start ? tx : found),
    undefined,
  );
  const current = (latest && bindFor(latest.start))?.payload.familyId ?? first.payload.familyId!;
  const lastEventAt = new Date(Math.max(...events.map((e) => e.occurredAt.getTime())));

  return [...new Set(binds.map((bind) => bind.payload.familyId!))].flatMap((familyId) => {
    const own = all.filter((tx) => bindFor(tx.start)?.payload.familyId === familyId);
    const isCurrent = familyId === current;
    if (!isCurrent && own.length === 0) return [];
    const paid = own.findLast((tx) => !refunds.get(tx.id)?.refunded);
    const lastRefund = own.length > 0 ? refunds.get(own.at(-1)!.id) : undefined;
    const refunded = lastRefund?.refunded === true;
    const status = isCurrent ? snapshot.status : 'ENDED';
    const until = accessUntil(provider, {
      status,
      paid,
      refunded,
      snapshot: isCurrent ? snapshot.event : null,
    });
    const bind = binds.findLast((b) => b.payload.familyId === familyId)!;
    return [
      {
        familyId,
        status,
        period: paid?.period ?? (isCurrent ? (snapshot.event.payload.period ?? null) : null),
        currentPeriodEnd: paid?.end ?? null,
        // Nothing left that was paid for: access ended with the refund.
        accessUntil:
          until ??
          (refunded
            ? new Date(
                lastRefund.event.payload.refundedAt ?? lastRefund.event.occurredAt.toISOString(),
              )
            : null),
        lastEventAt,
        customerId: customerId?.value ?? null,
        purchaserUserId: bind.payload.userId ?? null,
        refunded,
        amount: paid?.amount ?? null,
        currency: paid?.currency ?? null,
      },
    ];
  });
}

function accessUntil(
  provider: Provider,
  state: {
    status: SubscriptionStatus;
    paid: Transaction | undefined;
    refunded: boolean;
    snapshot: FoldEvent | null;
  },
): Date | null {
  const { status, paid, refunded, snapshot } = state;
  const end = paid?.end ?? null;
  const later = (date: Date | null, ms: number) =>
    date && new Date(date.getTime() + (refunded ? 0 : ms));
  switch (status) {
    case 'ACTIVE':
      return later(end, paid?.trial ? 0 : RENEWAL_GRACE_MS);
    case 'PAST_DUE': {
      if (provider === 'CREEM') return later(end, CREEM_PAST_DUE_MS);
      const grace = snapshot?.payload.graceUntil;
      return grace && !refunded && end ? new Date(grace) : end;
    }
    case 'ENDED': {
      const expired = provider === 'REVENUECAT' ? snapshot?.payload.periodEnd : undefined;
      return end && expired && Date.parse(expired) < end.getTime() ? new Date(expired) : end;
    }
    default:
      return end;
  }
}
