import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { resources } from '@kp/shared';
import { JobHandler } from '../../core/jobs/job-handler.js';
import { describeError } from '../../core/logging/redact.js';
import { captureSignal } from '../../core/monitoring/monitoring.js';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import { PUSH, type PushProvider, type PushTicket } from '../../core/providers/push.js';
import { formatTickets } from '../push/tickets.js';
import { RemindersService } from './reminders.service.js';
import { type Reminder } from './schedule.js';

const PLAN_HORIZON_MS = 48 * 3_600_000;
const FAMILY_BATCH = 100;
/** A claim this old belongs to a run that died: whether it sent is not known. */
const ABANDONED_MS = 3_600_000;

export interface PlanScope {
  familyId?: string;
  userId?: string;
}
export interface SendPayload {
  familyId: string;
  userId: string;
  occurrence: string;
}

class PushNotAccepted extends Error {
  override readonly name = 'PushNotAccepted';
}

/** Devices that can be reached: signed in and registered for push. */
const reachable = (userId: string | { in: string[] }, now: Date) => ({
  userId,
  expoPushToken: { not: null },
  session: { revokedAt: null, expiresAt: { gt: now } },
});

@Injectable()
export class ReminderJobs {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reminders: RemindersService,
    @Inject(PUSH) private readonly push: PushProvider,
  ) {}

  @JobHandler('reminders.plan', { every: 'hour' })
  async planJob(payload: unknown): Promise<void> {
    await this.plan(payload as PlanScope);
  }

  /** At least once: a failed job is retried only while the push was surely not accepted. */
  @JobHandler('reminders.send')
  async sendJob(payload: unknown): Promise<void> {
    await this.send(payload as SendPayload);
  }

  async plan(scope: PlanScope = {}, now = new Date()): Promise<void> {
    await this.prisma.reminderDelivery.updateMany({
      where: { status: 'SENDING', createdAt: { lt: new Date(now.getTime() - ABANDONED_MS) } },
      data: { status: 'UNKNOWN' },
    });
    let cursor: string | undefined;
    for (;;) {
      const families = await this.prisma.family.findMany({
        where: {
          status: 'ACTIVE',
          ...(scope.familyId && { id: scope.familyId }),
          ...(scope.userId && { memberships: { some: { userId: scope.userId } } }),
          ...(cursor && { AND: { id: { gt: cursor } } }),
        },
        select: { id: true },
        orderBy: { id: 'asc' },
        take: FAMILY_BATCH,
      });
      await this.planFamilies(
        families.map((f) => f.id),
        scope.userId,
        now,
      );
      if (families.length < FAMILY_BATCH) return;
      cursor = families.at(-1)!.id;
    }
  }

  async send({ familyId, userId, occurrence }: SendPayload, now = new Date()): Promise<void> {
    const data = await this.reminders.loadFamily(familyId, now);
    const member = data.members.find((m) => m.userId === userId);
    if (!member) return;
    // Recomputed from what is stored now: an edit, a new zone or a mark leaves nothing to send.
    const [pending] = await this.reminders.pending([{ member, data }], now, 0);
    const reminder = pending!.find((r) => r.occurrence === occurrence);
    if (!reminder || reminder.due > now || reminder.deadline <= now) return;
    const devices = await this.prisma.device.findMany({ where: reachable(userId, now) });
    if (devices.length === 0) return;
    const deliveryId = await this.claim(familyId, userId, reminder);
    if (!deliveryId) return;

    const { title, body } = resources[member.locale].reminders.push;
    let tickets: PushTicket[];
    try {
      tickets = await this.push.send(
        devices.map((device) => ({
          to: device.expoPushToken!,
          title,
          body,
          // No child, no kind: the payload passes through third parties.
          data: { type: 'reminder', familyId },
        })),
      );
    } catch (error) {
      // A provider reports its own doubts as tickets; a throw means it did not try.
      captureSignal('push_provider_error', { code: describeError(error).split('\n')[0]! });
      tickets = devices.map(() => ({ status: 'failed', deviceNotRegistered: false }));
    }
    await this.settle(deliveryId, devices, tickets);
  }

  /** A fixed number of short statements per batch: no transaction holds the whole run. */
  private async planFamilies(ids: string[], onlyUser: string | undefined, now: Date) {
    const families = await this.reminders.loadFamilies(ids, now);
    const everyone = [...families].flatMap(([familyId, data]) =>
      data.children.length === 0
        ? []
        : data.members
            .filter((member) => !onlyUser || member.userId === onlyUser)
            .map((member) => ({ familyId, member, data })),
    );
    const devices = await this.prisma.device.findMany({
      where: reachable({ in: everyone.map((r) => r.member.userId) }, now),
      select: { userId: true },
    });
    // Without a push token the app plans local notifications itself.
    const reached = new Set(devices.map((d) => d.userId));
    const requests = everyone.filter((r) => reached.has(r.member.userId));
    if (requests.length === 0) return;
    const pending = await this.reminders.pending(requests, now, PLAN_HORIZON_MS / 86_400_000);
    const jobs = requests.flatMap(({ familyId, member: { userId } }, i) =>
      pending[i]!.filter((r) => r.due.getTime() <= now.getTime() + PLAN_HORIZON_MS).map(
        ({ occurrence, due }) => ({
          id: randomUUID(),
          kind: 'reminders.send',
          dedupeKey: `reminder:${createHash('sha256')
            .update(`${userId}|${occurrence}|${due.getTime()}`)
            .digest('hex')}`,
          payload: { familyId, userId, occurrence },
          runAt: due > now ? due : now,
        }),
      ),
    );
    if (jobs.length === 0) return;
    // A run that sent nothing must not stand in the way, e.g. after zone A, B, A or a long outage.
    await this.prisma.job.deleteMany({
      where: {
        dedupeKey: { in: jobs.map((job) => job.dedupeKey) },
        status: { in: ['DONE', 'DEAD'] },
      },
    });
    await this.prisma.job.createMany({ data: jobs, skipDuplicates: true });
  }

  /**
   * The unique (user, occurrence) row is what allows at most one notification. Calendar groups may
   * overlap when their doses change, so those are checked dose by dose under a lock.
   */
  private claim(familyId: string, userId: string, reminder: Reminder): Promise<string | null> {
    const { occurrence, kind, due, childId, doses, birthDate } = reminder;
    return this.prisma.$transaction(async (tx) => {
      if (birthDate) {
        // Family before child, as every edit does; the insert below needs the family row anyway.
        await tx.$queryRaw`SELECT id FROM families WHERE id = ${familyId}::uuid FOR KEY SHARE`;
        const [child] = await tx.$queryRaw<{ same: boolean }[]>`
          SELECT "birthDate" = ${birthDate}::date AS same FROM children
          WHERE id = ${childId}::uuid FOR NO KEY UPDATE`;
        if (!child?.same) return null;
        const told = await tx.reminderDeliveryDose.count({
          where: {
            userId,
            childId,
            OR: doses.map(({ doseKey, stage }) => ({ doseKey, stage })),
            delivery: { status: { notIn: ['FAILED', 'SKIPPED'] } },
          },
        });
        if (told > 0) return null;
      }
      const id = randomUUID();
      const { count } = await tx.reminderDelivery.createMany({
        data: [{ id, familyId, userId, kind, occurrence, scheduledFor: due, attempts: 1 }],
        skipDuplicates: true,
      });
      let deliveryId: string = id;
      if (count === 0) {
        const [retried] = await tx.reminderDelivery.updateManyAndReturn({
          where: { userId, occurrence, status: { in: ['FAILED', 'SKIPPED'] } },
          data: { status: 'SENDING', attempts: { increment: 1 }, scheduledFor: due },
          select: { id: true },
        });
        if (!retried) return null;
        deliveryId = retried.id;
      }
      for (const { doseKey, stage } of doses) {
        await tx.reminderDeliveryDose.upsert({
          where: { userId_childId_doseKey_stage: { userId, childId, doseKey, stage } },
          create: { userId, childId, familyId, doseKey, stage, deliveryId },
          update: { deliveryId },
        });
      }
      return deliveryId;
    });
  }

  private async settle(
    deliveryId: string,
    devices: { id: string; expoPushToken: string | null }[],
    tickets: PushTicket[],
  ): Promise<void> {
    const accepted: { deviceId: string; token: string; ticketId: string }[] = [];
    let unknown = false;
    let failed = false;
    for (const [i, device] of devices.entries()) {
      const ticket = tickets[i] ?? { status: 'unknown' };
      if (ticket.status === 'ok') {
        accepted.push({
          deviceId: device.id,
          token: device.expoPushToken!,
          ticketId: ticket.ticketId,
        });
      } else if (ticket.status === 'unknown') {
        unknown = true;
      } else if (ticket.deviceNotRegistered) {
        await this.prisma.device.updateMany({
          where: { id: device.id, expoPushToken: device.expoPushToken },
          data: { expoPushToken: null, pushFailedAt: new Date() },
        });
      } else {
        failed = true;
      }
    }
    const status =
      accepted.length > 0 ? 'SENT' : unknown ? 'UNKNOWN' : failed ? 'FAILED' : 'SKIPPED';
    await this.prisma.reminderDelivery.updateMany({
      where: { id: deliveryId },
      data: { status, ticketId: accepted.length > 0 ? formatTickets(accepted) : null },
    });
    if (status === 'FAILED') throw new PushNotAccepted();
  }
}
