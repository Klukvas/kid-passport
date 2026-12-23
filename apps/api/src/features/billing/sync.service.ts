import { Inject, Injectable } from '@nestjs/common';
import { ENV, type Env } from '../../core/config/env.js';
import { CREEM, type CreemProvider, type CreemSubscription } from '../../core/providers/creem.js';
import { REVENUECAT, type RevenueCatProvider } from '../../core/providers/revenuecat.js';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import { type BillingIntent } from '../../generated/prisma/client.js';
import { creemProducts, creemReconcile, storeReconcile, storeSubscriptionId } from './events.js';
import { ProjectionService, type BindHint } from './projection.service.js';

/** Reads the provider's current state and feeds it into the same projection as the webhooks. */
@Injectable()
export class SyncService {
  readonly products;

  constructor(
    private readonly prisma: PrismaService,
    private readonly projection: ProjectionService,
    @Inject(CREEM) private readonly creem: CreemProvider,
    @Inject(REVENUECAT) private readonly revenueCat: RevenueCatProvider,
    @Inject(ENV) env: Env,
  ) {
    this.products = creemProducts(env.CREEM_PRODUCT_MONTHLY, env.CREEM_PRODUCT_YEARLY);
  }

  async creemSubscription(subscriptionId: string, hint: BindHint = {}): Promise<void> {
    const found = await this.creem.getSubscription(subscriptionId);
    if (found) await this.apply(found, hint);
  }

  /** For a state already read. */
  async apply(found: CreemSubscription, hint: BindHint = {}): Promise<void> {
    const { event, familyRef, intentId } = creemReconcile(found, this.products);
    await this.projection.ingest({
      provider: 'CREEM',
      subscriptionId: found.id,
      events: [event],
      hint: { familyRef, intentId, ...hint },
    });
  }

  /**
   * Everything the store holds for one of our users. `dropMissing`: after a transfer the
   * subscriptions that left the account are ended for it.
   */
  async store(userId: string, hint: BindHint = {}, dropMissing = false): Promise<void> {
    const subscriber = await this.revenueCat.getSubscriber(userId);
    const seen = new Set<string>();
    // The newest last, so that its state wins where two products share a subscription.
    for (const found of [...subscriber.subscriptions].sort(
      (a, b) => a.purchasedAt.getTime() - b.purchasedAt.getTime(),
    )) {
      const event = storeReconcile(userId, found);
      if (!event) continue;
      const { store } = found;
      const subscriptionId = storeSubscriptionId(userId, store);
      seen.add(subscriptionId);
      // An older product of the same store must not overwrite the running one.
      if (event.payload.status === 'ENDED' && this.superseded(subscriber.subscriptions, found)) {
        continue;
      }
      await this.projection.ingest({
        provider: 'REVENUECAT',
        subscriptionId,
        events: [event],
        hint,
      });
    }
    if (!dropMissing) return;
    const rows = await this.prisma.subscription.findMany({
      where: { provider: 'REVENUECAT', externalSubscriptionId: { startsWith: `${userId}:` } },
    });
    for (const { externalSubscriptionId: subscriptionId } of rows) {
      if (seen.has(subscriptionId)) continue;
      const now = new Date();
      await this.projection.ingest({
        provider: 'REVENUECAT',
        subscriptionId,
        events: [
          {
            externalEventId: `reconcile:gone:${subscriptionId}:${now.getTime()}`,
            subscriptionId,
            subjectRef: userId,
            externalTransactionId: null,
            type: 'reconcile',
            occurredAt: now,
            payload: { status: 'ENDED' },
            sandbox: false,
            ignoredReason: null,
          },
        ],
      });
    }
  }

  private superseded(
    all: { store: string; purchasedAt: Date; expiresAt: Date | null }[],
    old: { store: string; purchasedAt: Date },
  ): boolean {
    return all.some(
      (s) => s.store === old.store && s.purchasedAt > old.purchasedAt && s.expiresAt! > new Date(),
    );
  }

  /** A started purchase whose webhook may be lost. */
  async intent(intent: BillingIntent): Promise<void> {
    if (intent.provider === 'REVENUECAT') {
      await this.store(intent.userId, { familyId: intent.familyId });
      return;
    }
    if (!intent.externalCheckoutId) return;
    const checkout = await this.creem.getCheckout(intent.externalCheckoutId);
    if (checkout?.subscriptionId) {
      await this.creemSubscription(checkout.subscriptionId, { intentId: intent.id });
    } else if (checkout?.status === 'expired') {
      await this.prisma.billingIntent.updateMany({
        where: { id: intent.id },
        data: { resolvedAt: new Date() },
      });
    }
  }

  async family(familyId: string): Promise<void> {
    const rows = await this.prisma.subscription.findMany({
      where: { familyId, status: { not: 'ENDED' } },
    });
    const payers = new Set<string>();
    for (const row of rows) {
      if (row.provider === 'CREEM') await this.creemSubscription(row.externalSubscriptionId);
      else if (row.purchaserUserId) payers.add(row.purchaserUserId);
    }
    for (const userId of payers) await this.store(userId);
    const intents = await this.prisma.billingIntent.findMany({
      where: { familyId, resolvedAt: null, createdAt: { gt: sevenDaysAgo() } },
    });
    for (const intent of intents) await this.intent(intent);
  }
}

export const sevenDaysAgo = () => new Date(Date.now() - 7 * 86_400_000);
