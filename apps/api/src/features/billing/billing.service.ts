import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { webTrialDays } from '@kp/config';
import { webPrices } from '@kp/config/web-prices';
import {
  effectiveActiveChildId,
  planOf,
  type FamilyBilling,
  type StoreSync,
  type WebPlans,
} from '@kp/shared';
import { ENV, type Env } from '../../core/config/env.js';
import { ApiError } from '../../core/http/errors.js';
import { PlanService } from '../../core/authz/plan.service.js';
import { CREEM, type CreemProvider } from '../../core/providers/creem.js';
import { PrismaService, type Tx } from '../../core/prisma/prisma.service.js';
import { RateLimiter } from '../../core/rate-limit/rate-limiter.js';
import { type BillingPeriod, type Subscription } from '../../generated/prisma/client.js';
import { currentMember } from '../families/write-checks.js';
import { CancellationsService } from './cancellations.service.js';
import { periodOfProduct } from './events.js';
import { isDouble } from './projection.service.js';
import { SyncService } from './sync.service.js';

const ACTIVE_CHILD_COOLDOWN_MS = 30 * 86_400_000;
/** A checkout that is still being created; a second one would be a second charge. */
const CREATING_MS = 30_000;
const REUSE_MS = 86_400_000;

type PeriodInput = 'month' | 'year';
const toPeriod = (period: PeriodInput): BillingPeriod => (period === 'month' ? 'MONTH' : 'YEAR');
const iso = (date: Date | null | undefined) => date?.toISOString() ?? null;
const isPayer = (sub: Subscription, userId: string) =>
  sub.purchaserUserId === null || sub.purchaserUserId === userId;

@Injectable()
export class BillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlanService,
    private readonly limiter: RateLimiter,
    private readonly sync: SyncService,
    private readonly cancellations: CancellationsService,
    @Inject(CREEM) private readonly creem: CreemProvider,
    @Inject(ENV) private readonly env: Env,
  ) {}

  webPlans(): WebPlans {
    return {
      currency: webPrices.currency,
      trialDays: webTrialDays,
      plans: [
        { period: 'month', amount: webPrices.month },
        { period: 'year', amount: webPrices.year },
      ],
    };
  }

  async view(familyId: string, userId: string): Promise<FamilyBilling> {
    const family = await this.prisma.family.findUniqueOrThrow({
      where: { id: familyId },
      include: {
        entitlement: true,
        subscriptions: { orderBy: [{ lastEventAt: 'desc' }, { id: 'asc' }] },
        children: { select: { id: true, status: true, createdAt: true } },
      },
    });
    const pending = await this.prisma.externalCancellation.findMany({
      where: {
        externalSubscriptionId: { in: family.subscriptions.map((s) => s.externalSubscriptionId) },
        confirmedAt: null,
      },
    });
    const accessUntil = family.entitlement?.accessUntil ?? null;
    const plan = planOf({ accessUntil, now: new Date() });
    return {
      plan,
      accessUntil: iso(accessUntil),
      multipleSubscriptions: isDouble(family.subscriptions),
      canSubscribe: !family.deletionRequestedAt && !this.blocks(accessUntil, family.subscriptions),
      activeChildId: effectiveActiveChildId(family),
      activeChildChangeableAt: iso(this.changeableAt(plan, family.activeChildChangedAt)),
      subscriptions: family.subscriptions.map((sub) => ({
        source: sub.provider === 'CREEM' ? ('web' as const) : ('app_store' as const),
        period: sub.period === null ? null : sub.period === 'MONTH' ? 'month' : 'year',
        status: sub.status,
        currentPeriodEnd: iso(sub.currentPeriodEnd),
        accessUntil: iso(sub.accessUntil),
        isPayer: isPayer(sub, userId),
        cancelPending: pending.some((p) => p.externalSubscriptionId === sub.externalSubscriptionId),
      })),
    };
  }

  /** A purchase would be a second one: the plan is active, or a subscription may still charge. */
  private blocks(accessUntil: Date | null | undefined, subs: Subscription[]): boolean {
    return (
      (!!accessUntil && accessUntil > new Date()) ||
      subs.some((s) => ['ACTIVE', 'PAST_DUE', 'PAUSED'].includes(s.status))
    );
  }

  /** The checks every purchase passes, under the family lock. */
  private async assertMayBuy(tx: Tx, familyId: string, userId: string) {
    await this.plans.lockFamily(tx, familyId);
    await currentMember(tx, familyId, userId, 'billing.manage');
    const family = await tx.family.findUniqueOrThrow({
      where: { id: familyId },
      include: { entitlement: true, subscriptions: true },
    });
    if (family.deletionRequestedAt) throw new ApiError('CONFLICT');
    if (this.blocks(family.entitlement?.accessUntil, family.subscriptions)) {
      throw new ApiError('ALREADY_SUBSCRIBED');
    }
    return family;
  }

  async checkout(familyId: string, userId: string, period: PeriodInput): Promise<{ url: string }> {
    await this.limit('billing-checkout', userId, 10, 3600);
    const productId = this.sync.products[toPeriod(period)][0]!;
    const open = await this.prisma.$transaction(async (tx) => {
      await this.assertMayBuy(tx, familyId, userId);
      return tx.billingIntent.findFirst({
        where: {
          familyId,
          provider: 'CREEM',
          resolvedAt: null,
          externalCheckoutId: { not: null },
          createdAt: { gt: new Date(Date.now() - REUSE_MS) },
        },
        orderBy: { createdAt: 'desc' },
      });
    });
    if (open) {
      // One session can be paid only once, so a repeated click gets the same one.
      const found = await this.creem.getCheckout(open.externalCheckoutId!);
      if (found?.status === 'pending' && found.productId === productId && found.checkoutUrl) {
        return { url: found.checkoutUrl };
      }
      if (found?.subscriptionId) {
        await this.sync.creemSubscription(found.subscriptionId, { intentId: open.id });
      }
    }

    const { intentId, billingRef, email, locale, trial } = await this.prisma.$transaction(
      async (tx) => {
        const family = await this.assertMayBuy(tx, familyId, userId);
        // Another request has started a session since this one looked: the client retries
        // and then gets that session.
        const latest = await tx.billingIntent.findFirst({
          where: {
            familyId,
            provider: 'CREEM',
            resolvedAt: null,
            createdAt: { gt: new Date(Date.now() - REUSE_MS) },
          },
          orderBy: { createdAt: 'desc' },
        });
        if (
          latest &&
          latest.id !== open?.id &&
          (latest.externalCheckoutId || latest.createdAt.getTime() > Date.now() - CREATING_MS)
        ) {
          throw new ApiError('CONFLICT');
        }
        const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
        // One trial per family and per payer.
        const before =
          family.subscriptions.length > 0 ||
          (await tx.subscription.count({ where: { purchaserUserId: userId } })) > 0;
        const intentId = randomUUID();
        await tx.billingIntent.create({
          data: { id: intentId, familyId, userId, provider: 'CREEM' },
        });
        return {
          intentId,
          billingRef: family.billingRef,
          email: user.email,
          locale: user.locale,
          trial: !before && webTrialDays > 0,
        };
      },
    );
    let checkout: { checkoutId: string; checkoutUrl: string };
    try {
      checkout = await this.creem.createCheckout({
        productId,
        requestId: intentId,
        customerEmail: email,
        successUrl: `${this.siteUrl()}/${locale}/account?checkout=return&familyId=${familyId}`,
        metadata: { familyRef: billingRef, intentId },
        ...(trial && { trialDays: webTrialDays }),
      });
    } catch (error) {
      await this.prisma.billingIntent.deleteMany({ where: { id: intentId } });
      throw error;
    }
    await this.prisma.billingIntent.updateMany({
      where: { id: intentId },
      data: { externalCheckoutId: checkout.checkoutId },
    });
    return { url: checkout.checkoutUrl };
  }

  async portal(familyId: string, userId: string) {
    await this.limit('billing-portal', userId, 20, 600);
    const sub = await this.prisma.subscription.findFirst({
      where: { familyId, provider: 'CREEM', externalCustomerId: { not: null } },
      orderBy: { lastEventAt: 'desc' },
    });
    if (!sub) throw new ApiError('NOT_FOUND');
    // The portal signs in as the payer: their cards and every invoice of theirs.
    if (!isPayer(sub, userId)) throw new ApiError('FORBIDDEN');
    const link = await this.creem.portalLink(sub.externalCustomerId!);
    return { url: link.url, expiresAt: link.expiresAt.toISOString() };
  }

  /** Any parent may stop the charges. The request is kept until Creem confirms it. */
  async cancel(familyId: string, userId: string): Promise<FamilyBilling> {
    const rows = await this.prisma.$transaction(async (tx) => {
      await this.plans.lockFamily(tx, familyId);
      await currentMember(tx, familyId, userId, 'billing.manage');
      const subs = await tx.subscription.findMany({ where: { familyId, provider: 'CREEM' } });
      if (subs.length === 0) throw new ApiError('NOT_FOUND');
      const running = subs.filter((s) => ['ACTIVE', 'PAST_DUE', 'PAUSED'].includes(s.status));
      const ids = running.map((s) => s.externalSubscriptionId);
      await tx.externalCancellation.createMany({
        data: ids.map((externalSubscriptionId) => ({
          id: randomUUID(),
          provider: 'CREEM' as const,
          externalSubscriptionId,
          entityId: familyId,
        })),
        skipDuplicates: true,
      });
      return tx.externalCancellation.findMany({ where: { externalSubscriptionId: { in: ids } } });
    });
    for (const row of rows) await this.cancellations.attempt(row);
    return this.view(familyId, userId);
  }

  async resume(familyId: string, userId: string): Promise<FamilyBilling> {
    await this.limit('billing-resume', userId, 10, 600);
    const target = await this.prisma.$transaction(async (tx) => {
      await this.plans.lockFamily(tx, familyId);
      await currentMember(tx, familyId, userId, 'billing.manage');
      const family = await tx.family.findUniqueOrThrow({
        where: { id: familyId },
        include: { subscriptions: { orderBy: { lastEventAt: 'desc' } } },
      });
      if (family.deletionRequestedAt) throw new ApiError('CONFLICT');
      const pending = await tx.externalCancellation.findMany({ where: { entityId: familyId } });
      const target = family.subscriptions.find(
        (s) =>
          s.provider === 'CREEM' &&
          ((s.status === 'CANCEL_SCHEDULED' && !!s.accessUntil && s.accessUntil > new Date()) ||
            pending.some((p) => p.externalSubscriptionId === s.externalSubscriptionId)),
      );
      if (!target) throw new ApiError('CONFLICT');
      if (!isPayer(target, userId)) throw new ApiError('FORBIDDEN');
      const others = family.subscriptions.filter(
        (s) => s.externalSubscriptionId !== target.externalSubscriptionId,
      );
      if (others.some((s) => s.status === 'ACTIVE' || s.status === 'PAST_DUE')) {
        throw new ApiError('ALREADY_SUBSCRIBED');
      }
      await tx.externalCancellation.deleteMany({
        where: { externalSubscriptionId: target.externalSubscriptionId },
      });
      return target;
    });
    const id = target.externalSubscriptionId;
    const found = await this.creem.getSubscription(id);
    if (found?.status === 'scheduled_cancel') await this.creem.resumeSubscription(id);
    await this.sync.creemSubscription(id);
    return this.view(familyId, userId);
  }

  async changePeriod(
    familyId: string,
    userId: string,
    period: PeriodInput,
  ): Promise<FamilyBilling> {
    const sub = await this.prisma.subscription.findFirst({
      where: { familyId, provider: 'CREEM', status: { not: 'ENDED' } },
      orderBy: { lastEventAt: 'desc' },
    });
    if (!sub) throw new ApiError('NOT_FOUND');
    if (!isPayer(sub, userId)) throw new ApiError('FORBIDDEN');
    if (sub.status !== 'ACTIVE') throw new ApiError('CONFLICT');
    const id = sub.externalSubscriptionId;
    // A change to the longer period charges at once: never twice in parallel.
    await this.limit('billing-change-period', id, 1, 60);
    const found = await this.creem.getSubscription(id);
    if (!found) throw new ApiError('PROVIDER_UNAVAILABLE');
    const target = toPeriod(period);
    if (periodOfProduct(this.sync.products, found.product) !== target) {
      await this.creem.changeProduct(
        id,
        this.sync.products[target][0]!,
        target === 'YEAR' ? 'proration-charge-immediately' : 'proration-none',
      );
    }
    await this.sync.creemSubscription(id);
    return this.view(familyId, userId);
  }

  /** On return from the checkout, or when the page looks out of date. */
  async refresh(familyId: string, userId: string): Promise<FamilyBilling> {
    await this.limit('billing-sync', familyId, 10, 60);
    await this.sync.family(familyId);
    return this.view(familyId, userId);
  }

  async storeIntent(familyId: string, userId: string): Promise<{ appUserId: string }> {
    await this.limit('billing-store-intent', userId, 20, 600);
    await this.prisma.$transaction(async (tx) => {
      await this.assertMayBuy(tx, familyId, userId);
      const latest = await tx.billingIntent.findFirst({
        where: { userId, provider: 'REVENUECAT' },
        orderBy: { createdAt: 'desc' },
      });
      if (latest?.familyId !== familyId || latest.resolvedAt) {
        await tx.billingIntent.create({
          data: { id: randomUUID(), familyId, userId, provider: 'REVENUECAT' },
        });
      } else {
        await tx.billingIntent.update({
          where: { id: latest.id },
          data: { createdAt: new Date() },
        });
      }
    });
    return { appUserId: userId };
  }

  /** After a purchase or a restore in the app: the store is asked, the client is not believed. */
  async storeSync(familyId: string, userId: string): Promise<StoreSync> {
    await this.limit('billing-store-sync', userId, 20, 600);
    await this.sync.store(userId, { familyId });
    const now = new Date();
    const running = await this.prisma.subscription.findMany({
      where: { provider: 'REVENUECAT', purchaserUserId: userId, accessUntil: { gt: now } },
    });
    const entitlement = await this.prisma.familyEntitlement.findUnique({ where: { familyId } });
    const accessUntil = entitlement?.accessUntil ?? null;
    const plan = planOf({ accessUntil, now });
    const elsewhere = running.length > 0 && !running.some((s) => s.familyId === familyId);
    return {
      plan,
      accessUntil: iso(accessUntil),
      state: elsewhere ? 'linked_elsewhere' : plan === 'family' ? 'active' : 'none',
    };
  }

  /** Which child stays writable without the plan. The first change is free, then monthly. */
  async setActiveChild(familyId: string, userId: string, childId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.plans.lockFamily(tx, familyId);
      await currentMember(tx, familyId, userId, 'family.activeChild');
      const { entitlement, family } = await this.plans.load(familyId, tx);
      if (!family.children.some((c) => c.id === childId && c.status === 'ACTIVE')) {
        throw new ApiError('NOT_FOUND');
      }
      const plan = planOf(entitlement);
      const current = await tx.family.findUniqueOrThrow({ where: { id: familyId } });
      let changedAt = current.activeChildChangedAt;
      if (effectiveActiveChildId(family) !== childId) {
        if (this.changeableAt(plan, changedAt)) {
          throw new ApiError('CONFLICT', {
            fields: [{ path: 'childId', code: 'limit_reached' }],
          });
        }
        // With the plan every child is writable, so the choice costs nothing.
        if (plan === 'free') changedAt = new Date();
        await tx.family.update({
          where: { id: familyId },
          data: { activeChildId: childId, activeChildChangedAt: changedAt },
        });
      }
      return {
        activeChildId: childId,
        activeChildChangeableAt: iso(this.changeableAt(plan, changedAt)),
      };
    });
  }

  private changeableAt(plan: 'free' | 'family', changedAt: Date | null): Date | null {
    if (plan !== 'free' || !changedAt) return null;
    const at = new Date(changedAt.getTime() + ACTIVE_CHILD_COOLDOWN_MS);
    return at > new Date() ? at : null;
  }

  private siteUrl(): string {
    return (this.env.PUBLIC_WEB_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
  }

  private limit(action: string, subject: string, limit: number, windowSeconds: number) {
    return this.limiter.consume({ action, subject, limit, windowSeconds });
  }
}
