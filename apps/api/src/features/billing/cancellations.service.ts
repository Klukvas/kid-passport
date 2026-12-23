import { Inject, Injectable, Logger } from '@nestjs/common';
import { describeError } from '../../core/logging/redact.js';
import { captureSignal } from '../../core/monitoring/monitoring.js';
import { CREEM, type CreemProvider } from '../../core/providers/creem.js';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import { type ExternalCancellation } from '../../generated/prisma/client.js';
import { SyncService } from './sync.service.js';

const ALERT_AFTER_MS = 86_400_000;
/** Creem may still collect for these, so waiting for the end of a period is not enough. */
const RETRYING = new Set(['past_due', 'unpaid', 'paused', 'expired']);

/** A row in `external_cancellations` is a promise to cancel; it goes away once Creem confirms. */
@Injectable()
export class CancellationsService {
  private readonly logger = new Logger('Billing');

  constructor(
    private readonly prisma: PrismaService,
    private readonly sync: SyncService,
    @Inject(CREEM) private readonly creem: CreemProvider,
  ) {}

  /** Never throws: what is not confirmed stays for the next run. */
  async attempt(row: ExternalCancellation): Promise<boolean> {
    try {
      const id = row.externalSubscriptionId;
      let found = await this.creem.getSubscription(id);
      let mode: 'immediate' | 'scheduled' = 'scheduled';
      const done = () =>
        !found ||
        found.status === 'canceled' ||
        (mode === 'scheduled' && found.status === 'scheduled_cancel');
      if (found && RETRYING.has(found.status)) mode = 'immediate';
      if (!done()) {
        // The answer to the call is not trusted either way: the state afterwards decides.
        await this.creem
          .cancelSubscription(id, mode)
          .catch((error: unknown) => this.logger.warn(describeError(error)));
        found = await this.creem.getSubscription(id);
      }
      if (done()) {
        await this.prisma.externalCancellation.deleteMany({ where: { id: row.id } });
        if (found) await this.sync.apply(found);
        return true;
      }
    } catch (error) {
      this.logger.warn(describeError(error));
    }
    await this.prisma.externalCancellation.updateMany({
      where: { id: row.id },
      data: { attempts: { increment: 1 }, lastAttemptAt: new Date() },
    });
    if (row.createdAt.getTime() < Date.now() - ALERT_AFTER_MS) {
      captureSignal('billing_cancel_unconfirmed');
    }
    return false;
  }
}
