import { Inject, Injectable } from '@nestjs/common';
import { JobHandler } from '../../core/jobs/job-handler.js';
import { captureSignal } from '../../core/monitoring/monitoring.js';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import { PUSH, type PushProvider } from '../../core/providers/push.js';
import { parseTickets, tokenHash } from './tickets.js';

/** Receipts are asked for after this delay and are kept by the service for about a day. */
const SETTLE_MS = 15 * 60_000;
const EXPIRE_MS = 24 * 3_600_000;
const BATCH = 500;

@Injectable()
export class PushReceipts {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(PUSH) private readonly push: PushProvider,
  ) {}

  @JobHandler('push.receipts', { every: 'quarterHour' })
  async job(): Promise<void> {
    await this.run();
  }

  async run(now = new Date()): Promise<void> {
    await this.prisma.reminderDelivery.updateMany({
      where: { ticketId: { not: null }, createdAt: { lt: new Date(now.getTime() - EXPIRE_MS) } },
      data: { ticketId: null },
    });
    let after: string | undefined;
    for (;;) {
      const deliveries = await this.prisma.reminderDelivery.findMany({
        where: {
          ticketId: { not: null },
          createdAt: { lte: new Date(now.getTime() - SETTLE_MS) },
          ...(after && { id: { gt: after } }),
        },
        select: { id: true, ticketId: true },
        orderBy: { id: 'asc' },
        take: BATCH,
      });
      if (deliveries.length === 0) return;
      const sent = deliveries.map((d) => ({ id: d.id, tickets: parseTickets(d.ticketId!) }));
      const receipts = await this.push.receipts(
        sent.flatMap((d) => d.tickets.map((t) => t.ticketId)),
      );
      const statuses = new Map(receipts.map((r) => [r.ticketId, r.status]));
      if (receipts.some((r) => r.status === 'error')) captureSignal('push_receipt_error');
      for (const { id, tickets } of sent) {
        for (const ticket of tickets) {
          if (statuses.get(ticket.ticketId) === 'device_not_registered') {
            await this.forget(ticket.deviceId, ticket.tokenHash);
          }
        }
        // Kept until every ticket has a receipt.
        if (tickets.every((t) => statuses.has(t.ticketId))) {
          await this.prisma.reminderDelivery.updateMany({
            where: { id },
            data: { ticketId: null },
          });
        }
      }
      if (deliveries.length < BATCH) return;
      after = deliveries.at(-1)!.id;
    }
  }

  private async forget(deviceId: string, hash: string): Promise<void> {
    const device = await this.prisma.device.findUnique({ where: { id: deviceId } });
    if (!device?.expoPushToken || tokenHash(device.expoPushToken) !== hash) return;
    await this.prisma.device.updateMany({
      where: { id: deviceId, expoPushToken: device.expoPushToken },
      data: { expoPushToken: null, pushFailedAt: new Date() },
    });
  }
}
