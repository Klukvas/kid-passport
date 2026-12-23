import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { type ConsentKind, type RemovalPreview } from '@kp/shared';
import { PlanService } from '../../core/authz/plan.service.js';
import { ApiError } from '../../core/http/errors.js';
import { JobHandler } from '../../core/jobs/job-handler.js';
import { JobsService } from '../../core/jobs/jobs.service.js';
import {
  allowLongStatements,
  PrismaService,
  type Db,
  type Tx,
} from '../../core/prisma/prisma.service.js';
import {
  ConsentEraser,
  ConsentReassigner,
  MembershipEnded,
  type Condemned,
} from '../../core/registries/registries.js';
import { type Membership } from '../../generated/prisma/client.js';
import { FamilyNotifier } from './family-notifier.js';

const EXPORT_DAYS = 14;
/**
 * How long records that nobody covers are kept after their parent is gone: the export snapshot has
 * to be built, and the other parent can still keep them by giving consent.
 */
export const ORPHAN_HOLD_MS = 24 * 3_600_000;
export const END_TIMEOUT_MS = 30_000;
export const END_LIMITS = { statementMs: END_TIMEOUT_MS, lockMs: 10_000 };

/** The kinds that cover stored records. */
const RECORD_KINDS = ['HEALTH_DATA', 'DOCUMENTS'] as const satisfies ConsentKind[];

const total = (counts: Record<string, number>) =>
  Object.values(counts).reduce((sum, count) => sum + count, 0);

/**
 * What the end of a role does, inside the transaction that ends it. The caller holds the family
 * lock and updates the membership row itself.
 */
@Injectable()
export class MembershipEnd {
  constructor(
    private readonly prisma: PrismaService,
    private readonly eraser: ConsentEraser,
    private readonly reassigner: ConsentReassigner,
    private readonly hooks: MembershipEnded,
    private readonly jobs: JobsService,
    private readonly plans: PlanService,
    private readonly notifier: FamilyNotifier,
  ) {}

  /**
   * Returns `exportUntil` for a parent. `confirm` is the number of records the person was shown as
   * deleted: the change is refused if more than that would be.
   */
  async run(
    tx: Tx,
    member: Membership,
    confirm: number | undefined,
    now: Date,
  ): Promise<Date | null> {
    const { familyId, userId, id: membershipId, role } = member;
    // Counted before the hooks run: the one of the emergency feature revokes them for a parent.
    const links = await tx.emergencyLink.count({
      where: { familyId, revokedAt: null, expiresAt: { gt: now } },
    });
    await this.hooks.run(tx, { familyId, membershipId, userId, role });
    if (role !== 'PARENT') return null;

    const recordsUntil = await this.handOverRecords(tx, familyId, userId, confirm, now);

    await tx.invite.updateMany({
      where: { familyId, acceptedAt: null, revokedAt: null },
      data: { revokedAt: now },
    });
    await tx.ownershipTransfer.updateMany({
      where: {
        familyId,
        status: 'PENDING',
        OR: [{ fromMembershipId: membershipId }, { toMembershipId: membershipId }],
      },
      data: { status: 'CANCELED', resolvedAt: now },
    });
    // The snapshot itself is built by the export job.
    await tx.exportRequest.create({
      data: { id: randomUUID(), familyId, requestedBy: userId, reason: 'PARENT_REMOVED' },
    });
    const remaining = await this.notifier.parents(tx, familyId, userId);
    const key = `member:${membershipId}:v${member.version}`;
    await this.notifier.tell(tx, {
      familyId,
      userIds: remaining,
      kind: 'member.parentEnded',
      params: { membershipId },
      key: `${key}:parentEnded`,
      mail: recordsUntil ? 'parentEndedRecords' : 'parentEnded',
      date: recordsUntil ?? undefined,
    });
    if (recordsUntil) {
      await this.notifier.tell(tx, {
        familyId,
        userIds: remaining,
        kind: 'member.recordsWaiting',
        params: { membershipId, until: recordsUntil.toISOString() },
        key: `${key}:records`,
      });
    }
    if (links > 0) {
      await this.notifier.tell(tx, {
        familyId,
        userIds: remaining,
        kind: 'emergency.reissue',
        key: `${key}:reissue`,
      });
    }
    return new Date(now.getTime() + EXPORT_DAYS * 86_400_000);
  }

  /** What `run` would do with the records; nothing is changed. */
  async preview(familyId: string, userId: string, db: Db = this.prisma): Promise<RemovalPreview> {
    const moved: Record<string, number> = {};
    const deleted: Record<string, number> = {};
    for (const kind of RECORD_KINDS) {
      const heir = await this.heir(db, familyId, userId, kind);
      const counts = await this.eraser.count(db, kind, { familyId, consentUserId: userId });
      Object.assign(heir ? moved : deleted, counts);
    }
    return { moved, deleted };
  }

  /** Erases what had no heir, unless somebody can keep it by now. */
  @JobHandler('members.erase-records')
  async eraseLater(payload: unknown): Promise<void> {
    const { familyId, userId, endedAt, ids } = payload as Record<
      'familyId' | 'userId' | 'endedAt' | 'ids',
      string
    >;
    const before = new Date(endedAt);
    await this.prisma.$transaction(
      async (tx) => {
        await allowLongStatements(tx, END_LIMITS);
        await this.plans.lockFamily(tx, familyId);
        const due = new Date(before.getTime() + ORPHAN_HOLD_MS);
        if (Date.now() < due.getTime()) {
          return this.schedule(tx, { familyId, userId, endedAt, ids }, due);
        }
        // Back as a parent: the rows are under their consent again.
        const back = await tx.membership.count({
          where: { familyId, userId, role: 'PARENT', status: 'ACTIVE' },
        });
        if (back > 0) return;
        const condemned = JSON.parse(ids) as Partial<Record<ConsentKind, Condemned>>;
        for (const [kind, rows] of Object.entries(condemned) as [ConsentKind, Condemned][]) {
          const heir = await this.heir(tx, familyId, userId, kind);
          if (heir) {
            const handover = { familyId, from: userId, to: heir };
            await this.reassigner.reassign(tx, kind, handover, rows);
          } else {
            await this.eraser.eraseCondemned(tx, kind, { familyId, createdBefore: before }, rows);
          }
        }
      },
      { timeout: END_TIMEOUT_MS },
    );
  }

  /** Returns the moment until which records without an heir are kept, if there are any. */
  private async handOverRecords(
    tx: Tx,
    familyId: string,
    userId: string,
    confirm: number | undefined,
    now: Date,
  ): Promise<Date | null> {
    const shown = await this.preview(familyId, userId, tx);
    if (total(shown.deleted) > (confirm ?? 0)) {
      const code = confirm === undefined ? 'required' : 'invalid';
      throw new ApiError('CONFLICT', { fields: [{ path: 'confirm', code }], preview: shown });
    }
    const orphaned: Partial<Record<ConsentKind, Condemned>> = {};
    for (const kind of RECORD_KINDS) {
      const heir = await this.heir(tx, familyId, userId, kind);
      if (heir) {
        await this.reassigner.reassign(tx, kind, { familyId, from: userId, to: heir });
        continue;
      }
      const scope = { familyId, consentUserId: userId };
      if (total(await this.eraser.count(tx, kind, scope)) > 0) {
        orphaned[kind] = await this.eraser.ids(tx, kind, scope);
      }
    }
    if (Object.keys(orphaned).length === 0) return null;
    const until = new Date(now.getTime() + ORPHAN_HOLD_MS);
    const ids = JSON.stringify(orphaned);
    await this.schedule(tx, { familyId, userId, endedAt: now.toISOString(), ids }, until);
    return until;
  }

  /** The other parent, if they hold a consent of the kind; it stays held until the commit. */
  private async heir(
    db: Db,
    familyId: string,
    userId: string,
    kind: ConsentKind,
  ): Promise<string | null> {
    const [row] = await db.$queryRaw<{ userId: string }[]>`
      SELECT c."userId" FROM consents c
      JOIN memberships m ON m."familyId" = c."familyId" AND m."userId" = c."userId"
      WHERE c."familyId" = ${familyId}::uuid AND c."userId" <> ${userId}::uuid
        AND c.kind = ${kind}::"ConsentKind" AND c."withdrawnAt" IS NULL
        AND m.role = 'PARENT' AND m.status = 'ACTIVE'
      ORDER BY m."isOwner" DESC, c."userId" LIMIT 1
      FOR SHARE OF c`;
    return row?.userId ?? null;
  }

  private async schedule(
    tx: Tx,
    payload: Record<'familyId' | 'userId' | 'endedAt' | 'ids', string>,
    runAt: Date,
  ): Promise<void> {
    const { familyId, userId, endedAt } = payload;
    await this.jobs.enqueue(
      {
        kind: 'members.erase-records',
        // The time of planning too: a job that puts itself off still holds its own key.
        dedupeKey: `records:${familyId}:${userId}:${endedAt}:${Date.now()}`,
        payload,
        runAt,
      },
      tx,
    );
  }
}
