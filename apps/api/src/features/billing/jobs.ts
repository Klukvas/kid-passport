import { Inject, Injectable, Logger } from '@nestjs/common';
import { JobHandler, type JobContext } from '../../core/jobs/job-handler.js';
import { describeError } from '../../core/logging/redact.js';
import { MAIL, type MailProvider } from '../../core/mail/mail.js';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import { CancellationsService } from './cancellations.service.js';
import { billingMail } from './mail/billing-mail.js';
import { type NoticeKind } from './projection.service.js';
import { sevenDaysAgo, SyncService } from './sync.service.js';

@Injectable()
export class BillingJobs {
  private readonly logger = new Logger('Billing');

  constructor(
    private readonly prisma: PrismaService,
    private readonly sync: SyncService,
    private readonly cancellations: CancellationsService,
    @Inject(MAIL) private readonly mail: MailProvider,
  ) {}

  /** Finds what lost webhooks left behind: every running subscription and recent purchase. */
  @JobHandler('billing.reconcile', { every: 'day' })
  async reconcile(_payload: unknown, context: JobContext): Promise<void> {
    const rows = await this.prisma.subscription.findMany({
      where: { status: { not: 'ENDED' } },
      select: { provider: true, externalSubscriptionId: true, purchaserUserId: true },
    });
    const web = rows.filter((r) => r.provider === 'CREEM').map((r) => r.externalSubscriptionId);
    const payers = rows.flatMap((r) =>
      r.provider === 'REVENUECAT' && r.purchaserUserId ? [r.purchaserUserId] : [],
    );
    const intents = await this.prisma.billingIntent.findMany({
      where: { resolvedAt: null, createdAt: { gt: sevenDaysAgo() } },
    });
    const tasks = [
      ...[...new Set(web)].map((id) => () => this.sync.creemSubscription(id)),
      ...[...new Set(payers)].map((id) => () => this.sync.store(id)),
      ...intents.map((intent) => () => this.sync.intent(intent)),
    ];
    let failed = 0;
    for (const task of tasks) {
      if (context.signal.aborted) return;
      // One broken subscription must not hide the others.
      await task().catch((error: unknown) => {
        failed += 1;
        this.logger.warn(describeError(error));
      });
    }
    if (failed) throw new Error(`reconcile: ${failed} of ${tasks.length} failed`);
  }

  @JobHandler('billing.cancel', { every: 'hour' })
  async cancel(_payload: unknown, context: JobContext): Promise<void> {
    const rows = await this.prisma.externalCancellation.findMany({
      where: { provider: 'CREEM', confirmedAt: null },
      orderBy: { createdAt: 'asc' },
    });
    for (const row of rows) {
      if (context.signal.aborted) return;
      await this.cancellations.attempt(row);
    }
  }

  @JobHandler('billing.mail')
  async send(payload: unknown): Promise<void> {
    const { userId, mail, source, date, amount, currency } = payload as Record<string, string>;
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) return;
    await this.mail.send(
      billingMail(user.email, user.locale, user.timezone, {
        kind: mail as NoticeKind,
        source: source === 'web' ? 'web' : 'store',
        date: date ? new Date(date) : undefined,
        amount: amount ? Number(amount) : undefined,
        currency,
      }),
    );
  }
}
