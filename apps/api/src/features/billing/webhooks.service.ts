import { Inject, Injectable } from '@nestjs/common';
import { ApiError } from '../../core/http/errors.js';
import { captureSignal } from '../../core/monitoring/monitoring.js';
import { CREEM, type CreemProvider } from '../../core/providers/creem.js';
import { REVENUECAT, type RevenueCatProvider } from '../../core/providers/revenuecat.js';
import { type WebhookHeaders } from '../../core/providers/webhook.js';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import {
  fromCreem,
  fromRevenueCat,
  revenueCatEventSchema,
  type NewEvent,
  type RevenueCatBody,
} from './events.js';
import { ProjectionService, type BindHint } from './projection.service.js';
import { SyncService } from './sync.service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The signature is checked over the raw bytes before anything is read from them. */
@Injectable()
export class WebhooksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projection: ProjectionService,
    private readonly sync: SyncService,
    @Inject(CREEM) private readonly creem: CreemProvider,
    @Inject(REVENUECAT) private readonly revenueCat: RevenueCatProvider,
  ) {}

  async fromCreem(rawBody: Buffer | undefined, headers: WebhookHeaders): Promise<void> {
    if (!rawBody || !this.creem.verifyWebhook(rawBody, headers)) {
      throw new ApiError('UNAUTHENTICATED');
    }
    const found = fromCreem(parseJson(rawBody), this.sync.products);
    if (!found) throw new ApiError('VALIDATION');
    const { event, familyRef, intentId } = found;
    this.signalUnusable(event, 'CREEM');
    if (!event.subscriptionId) return this.projection.store('CREEM', event);
    await this.projection.ingest({
      provider: 'CREEM',
      subscriptionId: event.subscriptionId,
      events: [event],
      hint: { familyRef, intentId },
    });
  }

  async fromRevenueCat(rawBody: Buffer | undefined, headers: WebhookHeaders): Promise<void> {
    if (!rawBody || !this.revenueCat.verifyWebhook(rawBody, headers, new Date())) {
      throw new ApiError('UNAUTHENTICATED');
    }
    const parsed = revenueCatEventSchema.safeParse(parseJson(rawBody));
    if (!parsed.success) throw new ApiError('VALIDATION');
    const body = parsed.data.event;
    if (body.type === 'TRANSFER') return this.transfer(body);
    const userId = await this.resolveUser(body);
    const event = fromRevenueCat(body, userId);
    if (body.type !== 'TEST') this.signalUnusable(event, 'REVENUECAT');
    if (!event.subscriptionId) return this.projection.store('REVENUECAT', event);
    await this.projection.ingest({
      provider: 'REVENUECAT',
      subscriptionId: event.subscriptionId,
      events: [event],
    });
  }

  /** Money may have changed hands for something we cannot use. */
  private signalUnusable(event: NewEvent, provider: string): void {
    if (event.ignoredReason) captureSignal(`billing_${event.ignoredReason}`, { provider });
  }

  /** Our user among all the ids RevenueCat knows for the customer. */
  private async resolveUser(body: RevenueCatBody): Promise<string | null> {
    const ids = [body.original_app_user_id, body.app_user_id, ...(body.aliases ?? [])].flatMap(
      (id) => (id && UUID.test(id) ? [id.toLowerCase()] : []),
    );
    if (ids.length === 0) return null;
    const users = await this.prisma.user.findMany({ where: { id: { in: ids } } });
    const user = ids.find((id) => users.some((u) => u.id === id));
    if (user) return user;
    // A deleted account: its events still belong to the subscription they started.
    const earlier = await this.prisma.billingEvent.findFirst({
      where: { provider: 'REVENUECAT', subjectRef: { in: ids } },
      select: { subjectRef: true },
    });
    return earlier?.subjectRef ?? null;
  }

  /** Purchases moved between accounts: both sides are read again from the store. */
  private async transfer(body: RevenueCatBody): Promise<void> {
    const known = await this.prisma.billingEvent.findUnique({
      where: {
        provider_externalEventId: { provider: 'REVENUECAT', externalEventId: body.id },
      },
    });
    if (known) return;
    const ours = async (ids: string[] | null | undefined) => {
      const wanted = (ids ?? []).filter((id) => UUID.test(id)).map((id) => id.toLowerCase());
      const users = await this.prisma.user.findMany({ where: { id: { in: wanted } } });
      return users.map((user) => user.id);
    };
    const from = await ours(body.transferred_from);
    const to = await ours(body.transferred_to);
    // Read before the source loses them: what that family has paid for stays with it.
    const paid = await this.prisma.subscription.findFirst({
      where: {
        provider: 'REVENUECAT',
        purchaserUserId: { in: from },
        accessUntil: { gt: new Date() },
      },
      orderBy: { accessUntil: 'desc' },
    });
    const transfer: BindHint['transfer'] = paid
      ? { fromFamilyId: paid.familyId, paidUntil: paid.currentPeriodEnd ?? paid.accessUntil! }
      : undefined;
    for (const userId of from) await this.sync.store(userId, {}, true);
    for (const userId of to) await this.sync.store(userId, { transfer });
    // Stored last: a failed read is retried by the provider.
    await this.projection.store('REVENUECAT', {
      ...fromRevenueCat(body, to[0] ?? null),
      subscriptionId: null,
      ignoredReason: null,
    });
  }
}

function parseJson(rawBody: Buffer): unknown {
  try {
    return JSON.parse(rawBody.toString('utf8'));
  } catch {
    throw new ApiError('VALIDATION');
  }
}
