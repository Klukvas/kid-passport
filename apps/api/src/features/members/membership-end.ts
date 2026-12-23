import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { type ConsentKind, type RemovalPreview } from '@kp/shared';
import { PlanService } from '../../core/authz/plan.service.js';
import { ApiError } from '../../core/http/errors.js';
import { JobHandler } from '../../core/jobs/job-handler.js';
import { JobsService } from '../../core/jobs/jobs.service.js';
import { allowLongStatements, PrismaService, type Tx } from '../../core/prisma/prisma.service.js';
import {
  ConsentEraser,
  ConsentReassigner,
  MembershipEnded,
} from '../../core/registries/registries.js';
import { type Membership } from '../../generated/prisma/client.js';
import { FamilyNotifier } from './family-notifier.js';

const EXPORT_DAYS = 14;
/** How long an erasure waits for the export snapshot of the parent who is gone. */
const SNAPSHOT_WAIT_MS = 24 * 3_600_000;
const SNAPSHOT_RETRY_MS = 5 * 60_000;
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
   * Returns `exportUntil` for a parent. Refuses without `confirm` when records would be deleted.
   */
  async run(tx: Tx, member: Membership, confirm: boolean, now: Date): Promise<Date | null> {
    const { familyId, userId, id: membershipId, role } = member;
    // Counted before the hooks run: the one of the emergency feature revokes them for a parent.
    const links = await tx.emergencyLink.count({
      where: { familyId, revokedAt: null, expiresAt: { gt: now } },
    });
    await this.hooks.run(tx, { familyId, membershipId, userId, role });
    if (role !== 'PARENT') return null;

    await this.handOverRecords(tx, familyId, userId, confirm, now);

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
      mail: 'parentEnded',
    });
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
  async preview(familyId: string, userId: string): Promise<RemovalPreview> {
    const moved: Record<string, number> = {};
    const deleted: Record<string, number> = {};
    for (const kind of RECORD_KINDS) {
      const heir = await this.heir(this.prisma, familyId, userId, kind);
      const scope = { familyId, consentUserId: userId };
      const counts = await this.eraser.count(this.prisma, kind, scope);
      Object.assign(heir ? moved : deleted, counts);
    }
    return { moved, deleted };
  }

  @JobHandler('members.erase-records')
  async eraseLater(payload: unknown): Promise<void> {
    const { familyId, userId, endedAt, kinds } = payload as Record<
      'familyId' | 'userId' | 'endedAt' | 'kinds',
      string
    >;
    const before = new Date(endedAt);
    await this.prisma.$transaction(
      async (tx) => {
        await allowLongStatements(tx, END_LIMITS);
        await this.plans.lockFamily(tx, familyId);
        const waiting = Date.now() < before.getTime() + SNAPSHOT_WAIT_MS;
        const pending = await tx.exportRequest.count({
          where: { familyId, reason: 'PARENT_REMOVED', status: 'QUEUED' },
        });
        if (waiting && pending > 0) return this.schedule(tx, familyId, userId, before, kinds);
        // Back as a parent: the rows are under their consent again.
        const back = await tx.membership.count({
          where: { familyId, userId, role: 'PARENT', status: 'ACTIVE' },
        });
        if (back > 0) return;
        for (const kind of kinds.split(',') as ConsentKind[]) {
          await this.eraser.erase(tx, kind, {
            familyId,
            consentUserId: userId,
            createdBefore: before,
          });
        }
      },
      { timeout: END_TIMEOUT_MS },
    );
  }

  private async handOverRecords(
    tx: Tx,
    familyId: string,
    userId: string,
    confirm: boolean,
    now: Date,
  ): Promise<void> {
    const orphaned: ConsentKind[] = [];
    for (const kind of RECORD_KINDS) {
      const heir = await this.heir(tx, familyId, userId, kind);
      if (heir) {
        const createdAfter = await this.condemnedBefore(tx, familyId, userId, kind);
        await this.reassigner.reassign(tx, kind, {
          familyId,
          from: userId,
          to: heir,
          createdAfter,
        });
      } else {
        const scope = { familyId, consentUserId: userId };
        if (total(await this.eraser.count(tx, kind, scope)) > 0) orphaned.push(kind);
      }
    }
    if (orphaned.length === 0) return;
    if (!confirm) {
      throw new ApiError('CONFLICT', { fields: [{ path: 'confirm', code: 'required' }] });
    }
    // Deleted only once the snapshot that was just requested has had its chance.
    await this.schedule(tx, familyId, userId, now, orphaned.join(','));
  }

  /** The other parent, if they hold a consent of the kind; it stays held until the commit. */
  private async heir(
    db: Tx | PrismaService,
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

  /**
   * The moment of the latest withdrawal whose erasure of this person's rows is still waiting for
   * a snapshot: those rows stay theirs, so that the erasure still finds them.
   */
  private async condemnedBefore(
    tx: Tx,
    familyId: string,
    userId: string,
    kind: ConsentKind,
  ): Promise<Date | undefined> {
    const [row] = await tx.$queryRaw<{ at: Date | null }[]>`
      SELECT max(c."withdrawnAt") AS at FROM jobs j
      JOIN consents c ON c.id = (j.payload->>'consentId')::uuid
      WHERE j.kind = 'consents.erase' AND j.status = 'READY'
        AND c."familyId" = ${familyId}::uuid AND c.kind = ${kind}::"ConsentKind"
        AND j.payload->>'writer' IN ('all', ${userId})`;
    return row?.at ?? undefined;
  }

  private async schedule(
    tx: Tx,
    familyId: string,
    userId: string,
    endedAt: Date,
    kinds: string,
  ): Promise<void> {
    const runAt = new Date(Date.now() + SNAPSHOT_RETRY_MS);
    await this.jobs.enqueue(
      {
        kind: 'members.erase-records',
        dedupeKey: `records:${familyId}:${userId}:${endedAt.getTime()}:${runAt.getTime()}`,
        payload: { familyId, userId, endedAt: endedAt.toISOString(), kinds },
        runAt,
      },
      tx,
    );
  }
}
