import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ENV, type Env } from '../../core/config/env.js';
import { JobsService } from '../../core/jobs/jobs.service.js';
import { captureSignal } from '../../core/monitoring/monitoring.js';
import { PrismaService, type Tx } from '../../core/prisma/prisma.service.js';
import { type BillingProvider, type Subscription } from '../../generated/prisma/client.js';
import { NoticesService } from '../notices/notices.service.js';
import { type NewEvent } from './events.js';
import { BIND, fold, paidBy, RECONCILE, type EventData, type FamilyShare } from './fold.js';

/** Stored and acknowledged, but never part of the projection. */
const EXCLUDED = ['sandbox', 'unhandled_type', 'unknown_product', 'unknown_user'];

/** States in which nothing more is charged, as Creem and as the projection name them. */
const STOPPED = new Set(['scheduled_cancel', 'canceled', 'CANCEL_SCHEDULED', 'ENDED']);

export type NoticeKind =
  | 'active'
  | 'canceled'
  | 'paymentFailed'
  | 'ended'
  | 'refunded'
  | 'doubleSubscription'
  | 'payerLeft';

/** What tells which family a subscription belongs to. */
export interface BindHint {
  /** Creem: `metadata.familyRef`. */
  familyRef?: string;
  intentId?: string;
  /** Store: the family of the route the purchase was reported on. */
  familyId?: string;
  /** Store transfer: the purchase counts for another family only after this moment. */
  transfer?: { fromFamilyId: string; paidUntil: Date };
}

interface Ingest {
  provider: BillingProvider;
  subscriptionId: string;
  events: NewEvent[];
  hint?: BindHint;
}

/** Subscriptions whose access keeps being extended. */
const renews = (sub: { status: string; accessUntil: Date | null }, now: Date) =>
  (sub.status === 'ACTIVE' || sub.status === 'PAST_DUE') &&
  !!sub.accessUntil &&
  sub.accessUntil > now;

export const isDouble = (subs: readonly { status: string; accessUntil: Date | null }[]) => {
  const now = new Date();
  return subs.filter((sub) => renews(sub, now)).length > 1;
};

@Injectable()
export class ProjectionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly notices: NoticesService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Test-mode payments give nothing in production, except to the store review accounts. */
  private reasonFor(provider: BillingProvider, event: NewEvent): string | null {
    const review =
      provider === 'REVENUECAT' &&
      !!event.subjectRef &&
      this.env.billingSandboxUserIds.includes(event.subjectRef.toLowerCase());
    if (event.sandbox && this.env.NODE_ENV === 'production' && !review) return 'sandbox';
    return event.ignoredReason;
  }

  private rows(provider: BillingProvider, events: readonly NewEvent[]) {
    return events.map((event) => {
      const { subscriptionId, payload, ignoredReason, ...row } = event;
      void ignoredReason;
      return {
        ...row,
        id: randomUUID(),
        provider,
        externalSubscriptionId: subscriptionId,
        payload: payload as Record<string, string | number | boolean>,
        ignoredReason: this.reasonFor(provider, event),
        appliedAt: new Date(),
      };
    });
  }

  /** For events that concern no subscription. A repeat changes nothing. */
  async store(provider: BillingProvider, event: NewEvent): Promise<void> {
    await this.prisma.billingEvent.createMany({
      data: this.rows(provider, [event]),
      skipDuplicates: true,
    });
  }

  /**
   * One transaction: the lock of the subscription, the locks of the families in the order of
   * their ids, the events, the fold of all events and the two projections.
   */
  async ingest({ provider, subscriptionId, events, hint = {} }: Ingest): Promise<FamilyShare[]> {
    const signals = new Set<string>();
    const shares = await this.prisma.$transaction(async (tx) => {
      const lock = `billing:${provider}:${subscriptionId}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock}, 0))`;
      const where = { provider, externalSubscriptionId: subscriptionId };
      const existing = await tx.billingEvent.findMany({ where });
      const countable = events.filter((e) => !EXCLUDED.includes(this.reasonFor(provider, e) ?? ''));
      const known = [
        ...existing.filter((e) => !EXCLUDED.includes(e.ignoredReason ?? '')),
        ...countable.map((e) => ({ ...e, payload: e.payload as object })),
      ];
      const bind = countable.length
        ? await this.binding(tx, provider, subscriptionId, known, countable, hint)
        : undefined;
      const current = await tx.subscription.findMany({ where });
      const familyIds = [
        ...new Set([
          ...known.flatMap((e) => (e.type === BIND ? [(e.payload as EventData).familyId!] : [])),
          ...(bind ? [bind.payload.familyId!] : []),
          ...current.map((row) => row.familyId),
        ]),
      ].sort();
      for (const id of familyIds) {
        await tx.$queryRaw`SELECT id FROM families WHERE id = ${id}::uuid FOR UPDATE`;
      }
      const families = await tx.family.findMany({
        where: { id: { in: familyIds }, status: { not: 'PURGING' } },
        select: { id: true, deletionRequestedAt: true },
      });

      const added = events.filter((event) => !this.repeatsLatest(provider, event, existing));
      await tx.billingEvent.createMany({
        data: this.rows(provider, bind ? [...added, bind] : added),
        skipDuplicates: true,
      });
      const all = await tx.billingEvent.findMany({ where });
      const folded = fold(
        provider,
        all
          .filter((e) => !EXCLUDED.includes(e.ignoredReason ?? ''))
          .map((e) => ({ ...e, payload: e.payload as EventData })),
      );
      const shares = folded.filter((share) => families.some((f) => f.id === share.familyId));
      await this.project(tx, provider, subscriptionId, families, shares);
      await this.resolveIntents(tx, provider, shares, hint);
      await this.guardAgainstCharges(tx, provider, subscriptionId, {
        countable,
        familyRef: hint.familyRef,
        // From the bindings: the first events of a purchase may not project anything yet.
        boundTo: all.flatMap((e) => (e.type === BIND ? [(e.payload as EventData).familyId!] : [])),
        families,
        signals,
      });
      return shares;
    });
    for (const signal of signals) captureSignal(signal, { provider });
    return shares;
  }

  /** The store API has no version of a state, so an unchanged one is not stored again. */
  private repeatsLatest(
    provider: BillingProvider,
    event: NewEvent,
    existing: {
      type: string;
      occurredAt: Date;
      payload: unknown;
      externalTransactionId: string | null;
    }[],
  ): boolean {
    if (provider !== 'REVENUECAT' || event.type !== RECONCILE) return false;
    const latest = existing
      .filter((e) => e.type !== BIND)
      .sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())[0];
    const of = (payload: unknown, tx: string | null) =>
      JSON.stringify([tx, Object.entries(payload as object).sort()]);
    return (
      latest?.type === RECONCILE &&
      of(latest.payload, latest.externalTransactionId) ===
        of(JSON.parse(JSON.stringify(event.payload)), event.externalTransactionId)
    );
  }

  /** The `local.bind` event to add, if the subscription needs one now. */
  private async binding(
    tx: Tx,
    provider: BillingProvider,
    subscriptionId: string,
    known: { type: string; subjectRef: string | null; payload: unknown }[],
    incoming: NewEvent[],
    hint: BindHint,
  ): Promise<NewEvent | undefined> {
    const last = known
      .filter((e) => e.type === BIND)
      .map((e) => e.payload as EventData)
      .sort((a, b) => Date.parse(a.from!) - Date.parse(b.from!))
      .at(-1);
    const subject = known.find((e) => e.type !== BIND && e.subjectRef)?.subjectRef ?? undefined;
    const make = (familyId: string, from: Date, userId: string | undefined): NewEvent => ({
      externalEventId: `bind:${subscriptionId}:${familyId}:${from.getTime()}`,
      subscriptionId,
      subjectRef: subject ?? null,
      externalTransactionId: null,
      type: BIND,
      occurredAt: new Date(),
      payload: { familyId, from: from.toISOString(), userId },
      sandbox: false,
      ignoredReason: null,
    });
    const epoch = new Date(0);

    if (provider === 'CREEM') {
      if (last) return undefined;
      const familyRef = hint.familyRef ?? subject;
      if (!familyRef || !UUID.test(familyRef)) return undefined;
      const family = await tx.family.findFirst({
        where: { billingRef: familyRef, status: { not: 'PURGING' } },
        select: { id: true },
      });
      if (!family) return undefined;
      const intent =
        hint.intentId && UUID.test(hint.intentId)
          ? await tx.billingIntent.findFirst({ where: { id: hint.intentId, familyId: family.id } })
          : null;
      return make(family.id, epoch, intent?.userId);
    }

    const userId = last?.userId ?? subject;
    if (!userId) return undefined;
    if (!last) {
      const familyId = await this.familyForPayer(tx, userId, hint.familyId, true);
      if (!familyId) return undefined;
      const moved = hint.transfer && hint.transfer.fromFamilyId !== familyId;
      return make(familyId, moved ? hint.transfer!.paidUntil : epoch, userId);
    }
    // A payer who left the family takes the subscription along from the next payment on.
    const paysAgain = incoming.some((e) => paidBy(provider, e));
    if (!paysAgain && !hint.familyId) return undefined;
    const membership = await tx.membership.findUnique({
      where: { familyId_userId: { familyId: last.familyId!, userId } },
    });
    if (membership?.status === 'ACTIVE' && membership.role === 'PARENT') return undefined;
    const familyId = await this.familyForPayer(tx, userId, hint.familyId, false);
    if (!familyId || familyId === last.familyId) return undefined;
    return make(familyId, membership?.endedAt ?? new Date(), userId);
  }

  /** `first`: a purchase that was announced counts for its family even if the payer has left. */
  private async familyForPayer(
    tx: Tx,
    userId: string,
    preferred: string | undefined,
    first: boolean,
  ): Promise<string | undefined> {
    const memberships = await tx.membership.findMany({
      where: {
        userId,
        status: 'ACTIVE',
        role: 'PARENT',
        family: { status: { not: 'PURGING' } },
      },
      select: { familyId: true, isOwner: true },
    });
    const mine = (id: string | undefined) => memberships.find((m) => m.familyId === id)?.familyId;
    if (mine(preferred)) return preferred;
    const intent = await tx.billingIntent.findFirst({
      where: { userId, provider: 'REVENUECAT', family: { status: { not: 'PURGING' } } },
      orderBy: { createdAt: 'desc' },
    });
    if (intent && (first || mine(intent.familyId))) return intent.familyId;
    return (
      memberships.find((m) => m.isOwner)?.familyId ??
      (memberships.length === 1 ? memberships[0]!.familyId : undefined)
    );
  }

  private async project(
    tx: Tx,
    provider: BillingProvider,
    externalSubscriptionId: string,
    families: { id: string }[],
    shares: FamilyShare[],
  ): Promise<void> {
    for (const { id: familyId } of families) {
      const before = await tx.subscription.findMany({ where: { familyId } });
      const key = { provider, externalSubscriptionId, familyId };
      const share = shares.find((s) => s.familyId === familyId);
      if (share) {
        const data = {
          planKey: 'family',
          period: share.period,
          status: share.status,
          currentPeriodEnd: share.currentPeriodEnd,
          accessUntil: share.accessUntil,
          purchaserUserId: share.purchaserUserId,
          externalCustomerId: share.customerId,
          lastEventAt: share.lastEventAt,
        };
        await tx.subscription.upsert({
          where: { provider_externalSubscriptionId_familyId: key },
          create: { id: randomUUID(), ...key, ...data },
          update: data,
        });
      } else {
        await tx.subscription.deleteMany({ where: key });
      }
      const after = await this.recompute(tx, familyId);
      await this.announce(tx, familyId, externalSubscriptionId, before, after, share);
    }
  }

  /** The one entitlement of a family from all its subscriptions, whatever their source. */
  private async recompute(tx: Tx, familyId: string): Promise<Subscription[]> {
    const subs = await tx.subscription.findMany({ where: { familyId } });
    const until = Math.max(0, ...subs.map((s) => s.accessUntil?.getTime() ?? 0));
    const data = {
      planKey: 'family',
      accessUntil: until ? new Date(until) : null,
      doubleSubscription: isDouble(subs),
    };
    const known = await tx.familyEntitlement.findUnique({ where: { familyId } });
    if (!known) {
      if (subs.length) await tx.familyEntitlement.create({ data: { familyId, ...data } });
    } else if (
      known.accessUntil?.getTime() !== data.accessUntil?.getTime() ||
      known.doubleSubscription !== data.doubleSubscription
    ) {
      await tx.familyEntitlement.update({
        where: { familyId },
        data: { ...data, version: { increment: 1 } },
      });
    }
    return subs;
  }

  /** Only a change of the projection is announced, so late and repeated events stay silent. */
  private async announce(
    tx: Tx,
    familyId: string,
    subscriptionId: string,
    before: Subscription[],
    after: Subscription[],
    share: FamilyShare | undefined,
  ): Promise<void> {
    if (!share) return;
    const now = new Date();
    const was = before.find((s) => s.externalSubscriptionId === subscriptionId);
    const running = !!share.accessUntil && share.accessUntil > now;
    const source =
      after.find((s) => s.externalSubscriptionId === subscriptionId)?.provider === 'CREEM'
        ? 'web'
        : 'store';
    let kind: NoticeKind | undefined;
    if (share.refunded && was?.accessUntil && was.accessUntil > now && !running) kind = 'refunded';
    else if (was?.status === share.status) kind = undefined;
    else if (share.status === 'ACTIVE') kind = running ? 'active' : undefined;
    else if (share.status === 'CANCEL_SCHEDULED') kind = running ? 'canceled' : undefined;
    else if (share.status === 'PAST_DUE') kind = 'paymentFailed';
    else if (share.status === 'ENDED' && running) kind = 'canceled';
    else if (was && was.status !== 'PAUSED' && was.status !== 'ENDED') kind = 'ended';

    const stamp = `${subscriptionId}:${share.currentPeriodEnd?.toISOString() ?? 'none'}`;
    if (kind) {
      await this.tell(tx, familyId, kind, {
        stamp,
        date: share.accessUntil,
        mailTo: share.purchaserUserId,
        source,
        amount: share.amount,
        currency: share.currency,
      });
    }
    if (isDouble(after) && !isDouble(before)) {
      const ids = after.map((s) => s.externalSubscriptionId).sort();
      await this.tell(tx, familyId, 'doubleSubscription', {
        stamp: `${ids.join(',')}:${share.currentPeriodEnd?.toISOString() ?? 'none'}`,
        date: null,
        mailTo: null,
        source,
      });
      captureSignal('billing_double_subscription');
    }
  }

  /** A notice for every parent; a letter to the payer, or to the owner when none is known. */
  async tell(
    tx: Tx,
    familyId: string,
    kind: NoticeKind,
    message: {
      stamp: string;
      date: Date | null;
      mailTo: string | null;
      source: 'web' | 'store';
      amount?: number | null;
      currency?: string | null;
    },
  ): Promise<void> {
    const parents = await tx.membership.findMany({
      where: { familyId, role: 'PARENT', status: 'ACTIVE' },
      select: { userId: true, isOwner: true },
    });
    const key = `billing:${familyId}:${kind}:${message.stamp}`;
    const date = message.date?.toISOString();
    if (kind !== 'payerLeft') {
      for (const { userId } of parents) {
        await this.notices.create(
          {
            userId,
            familyId,
            kind: `billing.${kind}`,
            params: date ? { date } : undefined,
            dedupeKey: `${key}:${userId}`,
          },
          tx,
        );
      }
    }
    const to = message.mailTo ?? parents.find((p) => p.isOwner)?.userId;
    if (!to) return;
    await this.jobs.enqueue(
      {
        kind: 'billing.mail',
        dedupeKey: `mail:${key}:${to}`,
        payload: {
          userId: to,
          mail: kind,
          source: message.source,
          ...(date && { date }),
          ...(message.amount && message.currency
            ? { amount: String(message.amount), currency: message.currency }
            : {}),
        },
      },
      tx,
    );
  }

  private async resolveIntents(
    tx: Tx,
    provider: BillingProvider,
    shares: FamilyShare[],
    hint: BindHint,
  ): Promise<void> {
    for (const share of shares) {
      if (!share.accessUntil || share.accessUntil <= new Date()) continue;
      const which =
        provider === 'CREEM'
          ? { id: hint.intentId && UUID.test(hint.intentId) ? hint.intentId : undefined }
          : { userId: share.purchaserUserId ?? undefined };
      if (!which.id && !which.userId) continue;
      await tx.billingIntent.updateMany({
        where: { ...which, provider, familyId: share.familyId, resolvedAt: null },
        data: { resolvedAt: new Date() },
      });
    }
  }

  /** A web subscription of a family that is gone or going must not charge again. */
  private async guardAgainstCharges(
    tx: Tx,
    provider: BillingProvider,
    externalSubscriptionId: string,
    state: {
      countable: NewEvent[];
      familyRef: string | undefined;
      boundTo: string[];
      families: { id: string; deletionRequestedAt: Date | null }[];
      signals: Set<string>;
    },
  ): Promise<void> {
    const { countable, boundTo, families, signals } = state;
    const charges = countable.some(
      (e) =>
        !STOPPED.has(e.payload.status ?? '') &&
        (paidBy(provider, e) ||
          e.type === 'checkout.completed' ||
          (e.type === 'subscription.active' && e.payload.status === 'active')),
    );
    if (!charges) return;
    const bound = families.filter((f) => boundTo.includes(f.id));
    const gone = bound.length === 0;
    const leaving = bound.find((f) => f.deletionRequestedAt);
    if (!gone && !leaving) return;
    signals.add(gone ? 'billing_unknown_family' : 'billing_family_in_deletion');
    const entityId = leaving?.id ?? boundTo[0] ?? state.familyRef;
    // Without our reference the payment cannot be attributed; a person has to look at it.
    if (provider !== 'CREEM' || !entityId || !UUID.test(entityId)) return;
    await tx.externalCancellation.createMany({
      data: [{ id: randomUUID(), provider, externalSubscriptionId, entityId }],
      skipDuplicates: true,
    });
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
