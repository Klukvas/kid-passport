import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { type createTransferSchema, type OwnershipTransfer } from '@kp/shared';
import { type z } from 'zod';
import { AuditService } from '../../core/audit/audit.service.js';
import { PlanService } from '../../core/authz/plan.service.js';
import { hashToken } from '../../core/auth/tokens.js';
import { ENV, type Env } from '../../core/config/env.js';
import { AppHmac } from '../../core/crypto/app-hmac.js';
import { ApiError } from '../../core/http/errors.js';
import { JobHandler } from '../../core/jobs/job-handler.js';
import { JobsService } from '../../core/jobs/jobs.service.js';
import { MAIL, type MailProvider } from '../../core/mail/mail.js';
import { captureSignal } from '../../core/monitoring/monitoring.js';
import { describeError } from '../../core/logging/redact.js';
import { PrismaService, type Db, type Tx } from '../../core/prisma/prisma.service.js';
import { addressSubject } from '../../core/rate-limit/address-subject.js';
import { RateLimiter } from '../../core/rate-limit/rate-limiter.js';
import { type OwnershipTransfer as TransferRow } from '../../generated/prisma/client.js';
import { currentMember } from '../families/write-checks.js';
import { FamilyNotifier } from '../members/family-notifier.js';
import { formatMailDate } from '../members/mail/family-mail.js';
import { transferRequestMail } from './mail.js';

const DAY = 86_400_000;
const WAIT_MS = 14 * DAY;
const OBJECTION_BAN_MS = 90 * DAY;
/** Days after the request on which the owner gets a letter, latest first. */
const LETTER_DAYS = [13, 7, 0] as const;
/** How long before the transfer a request letter must have left. */
const NOTICE_MS = 7 * DAY;
const HOUR = 3_600_000;
/** A finished row in `jobs`: the provider accepted a request letter at `finishedAt`. */
const LETTER_ACCEPTED = 'ownership.letter-accepted';

type Create = z.output<typeof createTransferSchema>;

const ownsAnother = async (db: Db, userId: string, familyId: string) =>
  (await db.membership.count({
    where: {
      userId,
      isOwner: true,
      familyId: { not: familyId },
      family: { status: { not: 'PURGING' } },
    },
  })) > 0;

/** The row of the user is locked first: one owned family per person (plan 2.5). */
const lockUser = (tx: Tx, userId: string) =>
  tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;

const refused = (path: string) =>
  new ApiError('CONFLICT', { fields: [{ path, code: 'limit_reached' }] });

@Injectable()
export class OwnershipService {
  private readonly logger = new Logger('Ownership');

  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlanService,
    private readonly audit: AuditService,
    private readonly jobs: JobsService,
    private readonly hmac: AppHmac,
    private readonly limiter: RateLimiter,
    private readonly notifier: FamilyNotifier,
    @Inject(MAIL) private readonly mail: MailProvider,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async list(familyId: string) {
    const rows = await this.prisma.ownershipTransfer.findMany({
      where: { familyId },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: 20,
    });
    const until = await this.blockedUntil(this.prisma, familyId);
    return { transfers: rows.map(view), recoveryBlockedUntil: until?.toISOString() ?? null };
  }

  async create(familyId: string, userId: string, input: Create): Promise<OwnershipTransfer> {
    // Who would become the owner: their user row is locked before anything else.
    const newOwnerId =
      input.kind === 'RECOVERY'
        ? userId
        : (
            await this.prisma.membership.findFirst({
              where: { id: input.toMembershipId, familyId },
              select: { userId: true },
            })
          )?.userId;
    if (!newOwnerId) throw new ApiError('NOT_FOUND');
    if (input.kind === 'RECOVERY') {
      // Cancelling and asking again must not flood the owner with letters.
      await this.limiter.consume({
        action: 'ownership-recovery',
        subject: familyId,
        limit: 3,
        windowSeconds: 86_400,
      });
    }
    return this.prisma.$transaction(async (tx) => {
      await lockUser(tx, newOwnerId);
      await this.plans.lockFamily(tx, familyId);
      const actor = await currentMember(tx, familyId, userId, 'ownership.manage');
      const owner = await tx.membership.findFirstOrThrow({ where: { familyId, isOwner: true } });
      const target = await tx.membership.findFirst({
        where: { familyId, userId: newOwnerId, role: 'PARENT', status: 'ACTIVE' },
      });
      const direct = input.kind === 'DIRECT';
      if (direct && !actor.isOwner) throw new ApiError('FORBIDDEN');
      if (!direct && actor.isOwner) throw new ApiError('FORBIDDEN');
      if (!target) throw new ApiError('NOT_FOUND');
      if (target.isOwner) throw new ApiError('CONFLICT');
      // Neutral: whether the other person owns a family elsewhere is not the requester's business.
      if (await ownsAnother(tx, newOwnerId, familyId)) throw new ApiError('CONFLICT');

      const now = new Date();
      if (direct) {
        // The owner decided, so a waiting request has nothing left to ask for.
        await tx.ownershipTransfer.updateMany({
          where: { familyId, status: 'PENDING' },
          data: { status: 'CANCELED', resolvedAt: now },
        });
      } else {
        if (await tx.ownershipTransfer.count({ where: { familyId, status: 'PENDING' } })) {
          throw new ApiError('CONFLICT');
        }
        if (await this.blockedUntil(tx, familyId)) throw refused('kind');
      }
      const id = randomUUID();
      const row = await tx.ownershipTransfer.create({
        data: {
          id,
          familyId,
          fromMembershipId: owner.id,
          toMembershipId: target.id,
          kind: input.kind,
          createdAt: now,
          effectiveAt: direct ? now : new Date(now.getTime() + WAIT_MS),
          ...(direct
            ? { status: 'COMPLETED', resolvedAt: now }
            : { objectionTokenHash: hashToken(this.objectionToken(id)) }),
        },
      });
      if (direct) {
        await this.swap(tx, row, userId);
      } else {
        await this.audit.record(
          {
            familyId,
            actorUserId: userId,
            actorRole: actor.role,
            action: 'OWNERSHIP_REQUESTED',
            target: 'ownershipTransfer',
            targetId: id,
          },
          tx,
        );
        await this.enqueueLetter(tx, id, 0);
      }
      return view(row);
    });
  }

  /** Only the owner the request was made to. */
  async object(familyId: string, userId: string, id: string): Promise<OwnershipTransfer> {
    return this.resolve(familyId, userId, id, 'OBJECTED');
  }

  /** Only the parent who asked. */
  async cancel(familyId: string, userId: string, id: string): Promise<OwnershipTransfer> {
    return this.resolve(familyId, userId, id, 'CANCELED');
  }

  /** The link in a letter: no login, one use. Unknown and used tokens look the same. */
  async objectByToken(token: string, ip: string): Promise<void> {
    await this.limiter.consume({
      action: 'ownership-object-ip',
      subject: addressSubject(ip),
      limit: 30,
      windowSeconds: 3600,
    });
    const where = {
      objectionTokenHash: hashToken(token),
      status: 'PENDING',
      family: { status: { not: 'PURGING' } },
    } as const;
    const found = await this.prisma.ownershipTransfer.findFirst({ where });
    if (!found) throw new ApiError('NOT_FOUND');
    await this.prisma.$transaction(async (tx) => {
      await this.plans.lockFamily(tx, found.familyId);
      const row = await tx.ownershipTransfer.findFirst({
        where: { ...where, id: found.id },
        include: { from: { select: { userId: true, role: true } } },
      });
      if (!row) throw new ApiError('NOT_FOUND');
      await this.close(tx, row, 'OBJECTED', row.from.userId);
    });
  }

  @JobHandler('ownership.due', { every: 'hour' })
  async due(): Promise<void> {
    const now = Date.now();
    const pending = await this.prisma.ownershipTransfer.findMany({
      where: { status: 'PENDING', family: { status: { not: 'PURGING' } } },
    });
    let failure: unknown;
    for (const row of pending) {
      try {
        if (row.effectiveAt.getTime() <= now) {
          await this.complete(row.id);
          continue;
        }
        // After downtime only the latest letter that is due goes out.
        const day = LETTER_DAYS.find((d) => now >= row.createdAt.getTime() + d * DAY);
        if (day !== undefined) await this.enqueueLetter(this.prisma, row.id, day);
      } catch (error) {
        // One family must not hold up the others.
        this.logger.error(describeError(error));
        failure = error;
      }
    }
    if (failure) throw failure;
  }

  @JobHandler('mail.ownership-request')
  async sendRequestLetter(payload: unknown): Promise<void> {
    const { transferId, day } = payload as { transferId: string; day: string };
    const row = await this.prisma.ownershipTransfer.findFirst({
      where: { id: transferId, status: 'PENDING', family: { status: { not: 'PURGING' } } },
      include: { from: { include: { user: true } } },
    });
    if (!row) return;
    const { user } = row.from;
    if (user.purgingAt) return;
    await this.prisma.$transaction((tx) =>
      this.notifier.tell(tx, {
        familyId: row.familyId,
        userIds: [user.id],
        kind: 'ownership.requested',
        params: { transferId: row.id, effectiveAt: row.effectiveAt.toISOString() },
        key: `transfer:${row.id}:day${day}`,
      }),
    );
    const origin = new URL(this.env.PUBLIC_WEB_URL ?? 'http://localhost:3000').origin;
    // A first letter that leaves late still gives the owner the whole notice period.
    const told = await this.prisma.job.count({
      where: { kind: LETTER_ACCEPTED, payload: { path: ['transferId'], equals: row.id } },
    });
    const earliest = told > 0 ? 0 : Date.now() + NOTICE_MS;
    const effectiveAt = new Date(Math.max(row.effectiveAt.getTime(), earliest));
    const letter = {
      date: formatMailDate(effectiveAt, user.locale, user.timezone),
      link: `${origin}/object/${this.objectionToken(row.id)}`,
    };
    await this.mail.send(transferRequestMail(user.email, user.locale, letter, this.env.BRAND_NAME));
    // Only now: the transfer waits for a letter that the provider accepted.
    await this.prisma.$transaction(async (tx) => {
      // Not moved by the minutes a letter normally takes.
      if (effectiveAt.getTime() - row.effectiveAt.getTime() > HOUR) {
        await tx.ownershipTransfer.updateMany({
          where: { id: row.id, status: 'PENDING' },
          data: { effectiveAt },
        });
      }
      await this.jobs.recordDone(
        {
          kind: LETTER_ACCEPTED,
          dedupeKey: `transfer:${row.id}:accepted:${day}`,
          payload: { transferId: row.id },
        },
        tx,
      );
    });
  }

  private async noticeGiven(db: Db, transferId: string): Promise<boolean> {
    const accepted = await db.job.count({
      where: {
        kind: LETTER_ACCEPTED,
        payload: { path: ['transferId'], equals: transferId },
        finishedAt: { lte: new Date(Date.now() - NOTICE_MS) },
      },
    });
    return accepted > 0;
  }

  /** Overdue without notice: say so, and write again unless a letter is on its way or arrived. */
  private async chaseLetter(tx: Tx, transferId: string): Promise<void> {
    captureSignal('ownership_letter_missing');
    const sent = { payload: { path: ['transferId'], equals: transferId } };
    const underWay = await tx.job.count({
      where: {
        OR: [
          { kind: LETTER_ACCEPTED, ...sent },
          { kind: 'mail.ownership-request', status: 'READY', ...sent },
        ],
      },
    });
    if (underWay > 0) return;
    const day = new Date().toISOString().slice(0, 10);
    await this.enqueueLetter(tx, transferId, `retry-${day}`);
  }

  /** Runs the transfer if it is still waiting and everything it relies on still holds. */
  private async complete(id: string): Promise<void> {
    const found = await this.prisma.ownershipTransfer.findUnique({
      where: { id },
      include: { to: { select: { userId: true } } },
    });
    if (!found) return;
    const { familyId } = found;
    await this.prisma.$transaction(async (tx) => {
      await lockUser(tx, found.to.userId);
      await this.plans.lockFamily(tx, familyId);
      const row = await tx.ownershipTransfer.findFirst({
        where: {
          id,
          status: 'PENDING',
          effectiveAt: { lte: new Date() },
          family: { status: { not: 'PURGING' } },
        },
        include: { from: true, to: { include: { user: { select: { purgingAt: true } } } } },
      });
      if (!row) return;
      const { from, to } = row;
      const valid =
        from.status === 'ACTIVE' &&
        from.isOwner &&
        to.status === 'ACTIVE' &&
        to.role === 'PARENT' &&
        !to.user.purgingAt &&
        !(await ownsAnother(tx, to.userId, familyId));
      // Silence means consent only of someone who was told.
      if (valid && !(await this.noticeGiven(tx, id))) return this.chaseLetter(tx, id);
      const resolvedAt = new Date();
      await tx.ownershipTransfer.update({
        where: { id },
        data: { status: valid ? 'COMPLETED' : 'CANCELED', resolvedAt },
      });
      if (valid) return this.swap(tx, row, null);
      await this.notifier.tell(tx, {
        familyId,
        userIds: [to.userId],
        kind: 'ownership.canceled',
        params: { transferId: id },
        key: `transfer:${id}:canceled`,
      });
    });
  }

  private async swap(tx: Tx, row: TransferRow, actorUserId: string | null): Promise<void> {
    const { familyId, id } = row;
    // The old flag first: a family has one owner at any moment.
    const from = await tx.membership.update({
      where: { id: row.fromMembershipId },
      data: { isOwner: false, version: { increment: 1 } },
    });
    const to = await tx.membership.update({
      where: { id: row.toMembershipId },
      data: { isOwner: true, version: { increment: 1 } },
    });
    await this.audit.record(
      {
        familyId,
        actorUserId,
        actorRole: actorUserId ? 'PARENT' : null,
        action: 'OWNERSHIP_TRANSFERRED',
        target: 'ownershipTransfer',
        targetId: id,
        metadata: { kind: row.kind, to: to.id },
      },
      tx,
    );
    await this.notifier.tell(tx, {
      familyId,
      userIds: [from.userId, to.userId],
      kind: 'ownership.transferred',
      params: { transferId: id },
      key: `transfer:${id}:done`,
      mail: 'ownershipChanged',
    });
  }

  private resolve(familyId: string, userId: string, id: string, status: 'OBJECTED' | 'CANCELED') {
    return this.prisma.$transaction(async (tx) => {
      await this.plans.lockFamily(tx, familyId);
      const actor = await currentMember(tx, familyId, userId, 'ownership.manage');
      const row = await tx.ownershipTransfer.findFirst({ where: { id, familyId } });
      if (!row) throw new ApiError('NOT_FOUND');
      const allowed =
        status === 'OBJECTED'
          ? actor.isOwner && actor.id === row.fromMembershipId
          : actor.id === row.toMembershipId;
      if (!allowed) throw new ApiError('FORBIDDEN');
      if (row.status !== 'PENDING') throw new ApiError('CONFLICT');
      return view(await this.close(tx, row, status, userId));
    });
  }

  private async close(
    tx: Tx,
    row: TransferRow,
    status: 'OBJECTED' | 'CANCELED',
    actorUserId: string,
  ): Promise<TransferRow> {
    const { id, familyId } = row;
    const closed = await tx.ownershipTransfer.update({
      where: { id },
      data: { status, resolvedAt: new Date() },
    });
    const objected = status === 'OBJECTED';
    if (objected) {
      await this.audit.record(
        {
          familyId,
          actorUserId,
          actorRole: 'PARENT',
          action: 'OWNERSHIP_OBJECTED',
          target: 'ownershipTransfer',
          targetId: id,
        },
        tx,
      );
    }
    await this.notifier.tell(tx, {
      familyId,
      userIds: await this.notifier.parents(tx, familyId, actorUserId),
      kind: objected ? 'ownership.objected' : 'ownership.canceled',
      params: { transferId: id },
      key: `transfer:${id}:${status.toLowerCase()}`,
      ...(objected && { mail: 'ownershipObjected' as const }),
    });
    return closed;
  }

  private async blockedUntil(db: Db, familyId: string): Promise<Date | null> {
    const objected = await db.ownershipTransfer.findFirst({
      where: {
        familyId,
        status: 'OBJECTED',
        resolvedAt: { gt: new Date(Date.now() - OBJECTION_BAN_MS) },
      },
      orderBy: { resolvedAt: 'desc' },
    });
    return objected ? new Date(objected.resolvedAt!.getTime() + OBJECTION_BAN_MS) : null;
  }

  private async enqueueLetter(db: Db, transferId: string, day: number | string): Promise<void> {
    await this.jobs.enqueue(
      {
        kind: 'mail.ownership-request',
        dedupeKey: `transfer:${transferId}:letter:${day}`,
        payload: { transferId, day: String(day) },
      },
      db,
    );
  }

  /** Derived, not stored: every letter can carry the same link and jobs hold no secret. */
  private objectionToken(transferId: string): string {
    return Buffer.from(this.hmac.mac('transfer-objection', transferId)).toString('base64url');
  }
}

function view(row: TransferRow): OwnershipTransfer {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    fromMembershipId: row.fromMembershipId,
    toMembershipId: row.toMembershipId,
    createdAt: row.createdAt.toISOString(),
    effectiveAt: row.effectiveAt.toISOString(),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
  };
}
