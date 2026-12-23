import { Injectable } from '@nestjs/common';
import {
  addToDate,
  adultOn,
  canSwitchActiveChild,
  effectiveActiveChildId,
  isChildWritable,
  todayIn,
} from '@kp/shared';
import { AuditService } from '../../core/audit/audit.service.js';
import { PlanService } from '../../core/authz/plan.service.js';
import { FamilyCryptoService } from '../../core/crypto/family-crypto.service.js';
import { ApiError } from '../../core/http/errors.js';
import { JobHandler } from '../../core/jobs/job-handler.js';
import { PrismaService, type Tx } from '../../core/prisma/prisma.service.js';
import { type AuditAction, type Child } from '../../generated/prisma/client.js';
import { currentMember } from '../families/write-checks.js';
import { FamilyNotifier } from '../members/family-notifier.js';

const RESTORE_MS = 30 * 86_400_000;
const NOTICE_DAYS = 30;

const isoDate = (value: Date) => value.toISOString().slice(0, 10);

@Injectable()
export class LifecycleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: FamilyCryptoService,
    private readonly plans: PlanService,
    private readonly audit: AuditService,
    private readonly notifier: FamilyNotifier,
  ) {}

  /** Nothing is erased here: the purge after 30 days is a separate job. */
  async delete(familyId: string, userId: string, childId: string): Promise<void> {
    await this.change(familyId, userId, childId, async (tx, child) => {
      if (child.status === 'DELETION_PENDING') throw new ApiError('NOT_FOUND');
      const now = new Date();
      await this.moveSlot(tx, familyId, child.id, now);
      await tx.child.update({
        where: { id: child.id },
        data: { status: 'DELETION_PENDING', deletionRequestedAt: now, deletedByUserId: userId },
      });
      return { action: 'CHILD_DELETED', from: child.status, at: now };
    });
  }

  /**
   * A deleted child comes back within 30 days, over the plan limit as read-only. An archived one
   * becomes active again only if the plan has room for it.
   */
  async restore(familyId: string, userId: string, childId: string) {
    await this.change(familyId, userId, childId, async (tx, child) => {
      let status: 'ACTIVE' | 'ARCHIVED' = 'ACTIVE';
      if (child.status === 'DELETION_PENDING') {
        if (child.deletionRequestedAt!.getTime() + RESTORE_MS <= Date.now()) {
          throw new ApiError('NOT_FOUND');
        }
        // What it was before the deletion is in the log of that deletion.
        const deletion = await tx.auditLog.findFirst({
          where: { familyId, childId, action: 'CHILD_DELETED' },
          orderBy: { id: 'desc' },
        });
        const from = (deletion?.metadata as { from?: string } | null)?.from;
        if (from === 'ARCHIVED') status = 'ARCHIVED';
      } else if (child.status === 'ARCHIVED') {
        const activeCount = await tx.child.count({ where: { familyId, status: 'ACTIVE' } });
        await this.plans.assert(
          familyId,
          { operation: 'update', plan: 'ANY', quota: { kind: 'children', activeCount } },
          tx,
        );
      } else {
        throw new ApiError('CONFLICT');
      }
      if (status === 'ACTIVE') await this.keepSlot(tx, familyId, child.id);
      await tx.child.update({
        where: { id: child.id },
        data: { status, deletionRequestedAt: null, deletedByUserId: null },
      });
      return { action: 'CHILD_RESTORED', from: child.status, at: new Date() };
    });
    return this.state(familyId, childId);
  }

  /** Only from adulthood: an archived card is frozen. */
  async archive(familyId: string, userId: string, childId: string) {
    await this.change(familyId, userId, childId, async (tx, child) => {
      if (child.status === 'ARCHIVED') return null;
      if (child.status !== 'ACTIVE') throw new ApiError('NOT_FOUND');
      const owner = await tx.membership.findFirstOrThrow({
        where: { familyId, isOwner: true },
        select: { user: { select: { timezone: true } } },
      });
      if (todayIn(owner.user.timezone, new Date()) < adultOn(isoDate(child.birthDate))) {
        throw new ApiError('CONFLICT');
      }
      await tx.child.update({ where: { id: child.id }, data: { status: 'ARCHIVED' } });
      return { action: 'CHILD_ARCHIVED', from: child.status, at: new Date() };
    });
    return this.state(familyId, childId);
  }

  /**
   * Deleting the active child counts as choosing another one. If the choice may not change yet, or
   * there is nothing to change to, the deleted child stays chosen.
   */
  private async moveSlot(tx: Tx, familyId: string, childId: string, now: Date): Promise<void> {
    const { family } = await this.plans.load(familyId, tx);
    if (effectiveActiveChildId(family, now) !== childId) return;
    const next = effectiveActiveChildId(
      { activeChildId: null, children: family.children.filter((child) => child.id !== childId) },
      now,
    );
    await tx.family.update({
      where: { id: familyId },
      data:
        next && canSwitchActiveChild(family.activeChildChangedAt, now)
          ? { activeChildId: next, activeChildChangedAt: now }
          : { activeChildId: childId },
    });
  }

  /** A child that comes back does not take the slot from the one that holds it now. */
  private async keepSlot(tx: Tx, familyId: string, childId: string): Promise<void> {
    const { family } = await this.plans.load(familyId, tx);
    const current = effectiveActiveChildId(family);
    if (!current || current === childId) return;
    await tx.family.update({ where: { id: familyId }, data: { activeChildId: current } });
  }

  async deleted(familyId: string) {
    const rows = await this.prisma.child.findMany({
      where: {
        familyId,
        status: 'DELETION_PENDING',
        deletionRequestedAt: { gt: new Date(Date.now() - RESTORE_MS) },
      },
      orderBy: [{ deletionRequestedAt: 'desc' }, { id: 'asc' }],
    });
    const cipher = await this.crypto.forFamily(familyId);
    return {
      children: rows.map((row) => ({
        id: row.id,
        firstName: cipher.decrypt(
          { table: 'children', column: 'firstNameEnc', rowId: row.id },
          row.firstNameEnc,
        ),
        birthDate: isoDate(row.birthDate),
        deletedAt: row.deletionRequestedAt!.toISOString(),
        restoreUntil: new Date(row.deletionRequestedAt!.getTime() + RESTORE_MS).toISOString(),
      })),
    };
  }

  /**
   * "The threshold has passed and nobody was told", not "today is the day": a late run catches up
   * and a repeated one adds nothing.
   */
  @JobHandler('children.adult', { every: 'day' })
  async comingOfAge(): Promise<void> {
    // A day of slack for time zones ahead of UTC.
    const horizon = addToDate(todayIn('UTC', new Date()), { days: NOTICE_DAYS + 1 });
    const children = await this.prisma.child.findMany({
      where: {
        birthDate: { lte: new Date(`${addToDate(horizon, { years: -18 })}T00:00:00Z`) },
        adultNoticeAt: null,
        status: { in: ['ACTIVE', 'ARCHIVED'] },
        family: { status: { not: 'PURGING' } },
      },
      select: {
        id: true,
        familyId: true,
        birthDate: true,
        family: {
          select: {
            memberships: {
              where: { role: 'PARENT', status: 'ACTIVE' },
              select: { isOwner: true, user: { select: { id: true, timezone: true } } },
            },
          },
        },
      },
    });
    for (const child of children) {
      const parents = child.family.memberships;
      // The calendar date of the owner decides for the family.
      const owner = parents.find((p) => p.isOwner) ?? parents[0];
      if (!owner) continue;
      const today = todayIn(owner.user.timezone, new Date());
      const adult = adultOn(isoDate(child.birthDate));
      if (today < addToDate(adult, { days: -NOTICE_DAYS })) continue;
      const due = today >= adult;
      await this.prisma.$transaction(async (tx) => {
        await this.notifier.tell(tx, {
          familyId: child.familyId,
          userIds: parents.map((p) => p.user.id),
          kind: due ? 'child.adult' : 'child.adultSoon',
          params: { childId: child.id, date: adult },
          key: `child:${child.id}:${due ? 'adult' : 'adultSoon'}`,
          mail: due ? 'adult' : 'adultSoon',
          date: adult,
        });
        if (due) {
          await tx.child.updateMany({
            where: { id: child.id },
            data: { adultNoticeAt: new Date() },
          });
        }
      });
    }
  }

  private async state(familyId: string, childId: string) {
    const { entitlement, family } = await this.plans.load(familyId);
    return {
      id: childId,
      status: family.children.find((c) => c.id === childId)!.status,
      writable: isChildWritable(entitlement, family, childId),
    };
  }

  /** Lock, recheck, change, record and tell the other parent, all or nothing. */
  private async change(
    familyId: string,
    userId: string,
    childId: string,
    run: (tx: Tx, child: Child) => Promise<{ action: AuditAction; from: string; at: Date } | null>,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.plans.lockFamily(tx, familyId);
      const actor = await currentMember(tx, familyId, userId, 'child.delete');
      const child = await tx.child.findFirst({ where: { id: childId, familyId } });
      if (!child || child.status === 'PURGING') throw new ApiError('NOT_FOUND');
      const done = await run(tx, child);
      if (!done) return;
      await this.audit.record(
        {
          familyId,
          childId,
          actorUserId: userId,
          actorRole: actor.role,
          action: done.action,
          target: 'child',
          targetId: childId,
          metadata: { from: done.from },
        },
        tx,
      );
      const kind = {
        CHILD_DELETED: 'child.deleted',
        CHILD_RESTORED: 'child.restored',
        CHILD_ARCHIVED: 'child.archived',
      }[done.action as 'CHILD_DELETED' | 'CHILD_RESTORED' | 'CHILD_ARCHIVED'];
      await this.notifier.tell(tx, {
        familyId,
        userIds: await this.notifier.parents(tx, familyId, userId),
        kind,
        params: { childId },
        key: `child:${childId}:${kind}:${done.at.getTime()}`,
        ...(done.action === 'CHILD_DELETED' && { mail: 'childDeleted' as const }),
      });
    });
  }
}
