import { Injectable } from '@nestjs/common';
import { planModeFor } from '@kp/config';
import { type Member, type Role, type updateMemberSchema } from '@kp/shared';
import { type z } from 'zod';
import { AuditService } from '../../core/audit/audit.service.js';
import { PlanService } from '../../core/authz/plan.service.js';
import { FamilyCryptoService } from '../../core/crypto/family-crypto.service.js';
import { ApiError } from '../../core/http/errors.js';
import { allowLongStatements, PrismaService, type Tx } from '../../core/prisma/prisma.service.js';
import { type Membership } from '../../generated/prisma/client.js';
import { currentMember } from '../families/write-checks.js';
import { protectedFormerOwner } from '../ownership/protection.js';
import { FamilyNotifier } from './family-notifier.js';
import { END_LIMITS, END_TIMEOUT_MS, MembershipEnd } from './membership-end.js';

type Update = z.output<typeof updateMemberSchema>;
type Actor = { id: string; role: Role; isOwner: boolean };

const invalid = (path: string, code: 'invalid' | 'required' | 'invalid_date') =>
  new ApiError('VALIDATION', { fields: [{ path, code }] });

@Injectable()
export class MembersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: FamilyCryptoService,
    private readonly plans: PlanService,
    private readonly audit: AuditService,
    private readonly ending: MembershipEnd,
    private readonly notifier: FamilyNotifier,
  ) {}

  /** Current members, those with a passed term included so that a parent can extend them. */
  async list(familyId: string): Promise<Member[]> {
    const rows = await this.prisma.membership.findMany({
      where: { familyId, status: 'ACTIVE' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return Promise.all(rows.map((row) => this.view(row)));
  }

  async update(familyId: string, userId: string, targetId: string, input: Update) {
    const row = await this.locked(familyId, userId, 'members.manage', async (tx, actor) => {
      const target = await this.target(tx, familyId, targetId);
      // The owner's role changes only by a transfer of ownership.
      if (target.isOwner) throw new ApiError('FORBIDDEN');
      const role = input.role ?? target.role;
      if (target.role === 'PARENT' && role !== 'PARENT') {
        await this.assertMayEndParent(tx, familyId, actor, target.id);
      }
      const expiresAt = newExpiry(target, role, input.accessExpiresAt);
      const roleChanged = role !== target.role;
      if (!roleChanged && expiresAt?.getTime() === target.expiresAt?.getTime()) return target;
      await this.assertPlanAllows(tx, familyId, target, role, expiresAt);

      const now = new Date();
      const exportUntil = roleChanged
        ? await this.ending.run(tx, target, input.confirm, now)
        : null;
      const updated = await tx.membership.update({
        where: { id: target.id },
        data: {
          role,
          expiresAt,
          version: { increment: 1 },
          ...(exportUntil && { exportUntil }),
          ...(role === 'PARENT' && { exportUntil: null }),
        },
      });
      await this.audit.record(
        {
          familyId,
          actorUserId: userId,
          actorRole: actor.role,
          action: roleChanged ? 'ROLE_CHANGED' : 'ACCESS_EXTENDED',
          target: 'membership',
          targetId: target.id,
          metadata: roleChanged ? { from: target.role, to: role } : { role },
        },
        tx,
      );
      await this.notifier.tell(tx, {
        familyId,
        userIds: [target.userId],
        kind: roleChanged ? 'member.roleChanged' : 'member.termChanged',
        params: {
          membershipId: target.id,
          role,
          ...(expiresAt && { expiresAt: expiresAt.toISOString() }),
          ...(exportUntil && { exportUntil: exportUntil.toISOString() }),
        },
        key: `member:${target.id}:v${updated.version}:changed`,
        mail: exportUntil ? 'accessChangedExport' : 'accessChanged',
        date: exportUntil ?? undefined,
      });
      return updated;
    });
    return this.view(row);
  }

  async remove(familyId: string, userId: string, targetId: string, confirm: number | undefined) {
    return this.locked(familyId, userId, 'members.manage', async (tx, actor) => {
      const target = await this.target(tx, familyId, targetId);
      if (target.isOwner) throw new ApiError('FORBIDDEN');
      if (target.role === 'PARENT') {
        await this.assertMayEndParent(tx, familyId, actor, target.id);
      }
      // A removed person may hold another invitation: none stays open.
      const { count } = await tx.invite.updateMany({
        where: { familyId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
        data: { revokedAt: new Date() },
      });
      await this.end(tx, target, 'REMOVED', confirm, userId, actor.role);
      return { invitesRevoked: count };
    });
  }

  async leave(familyId: string, userId: string, confirm: number | undefined): Promise<void> {
    await this.locked(familyId, userId, 'family.leave', async (tx, actor) => {
      const own = await this.target(tx, familyId, actor.id);
      await this.end(tx, own, 'LEFT', confirm, userId, actor.role);
    });
  }

  async preview(familyId: string, targetId: string) {
    const target = await this.target(this.prisma, familyId, targetId);
    if (target.role !== 'PARENT') return { moved: {}, deleted: {} };
    return this.ending.preview(familyId, target.userId);
  }

  private async end(
    tx: Tx,
    target: Membership,
    status: 'REMOVED' | 'LEFT',
    confirm: number | undefined,
    actorUserId: string,
    actorRole: Role,
  ): Promise<void> {
    const { familyId, userId, id, role } = target;
    const now = new Date();
    // A parent who was demoted first keeps the right to export they got then.
    const exportUntil = (await this.ending.run(tx, target, confirm, now)) ?? target.exportUntil;
    // The notice and the letter name it only while it still stands.
    const canExport = exportUntil && exportUntil > now ? exportUntil : null;
    const { version } = await tx.membership.update({
      where: { id },
      data: { status, endedAt: now, exportUntil, version: { increment: 1 } },
    });
    const removed = status === 'REMOVED';
    await this.audit.record(
      {
        familyId,
        actorUserId,
        actorRole,
        action: removed ? 'MEMBER_REMOVED' : 'MEMBER_LEFT',
        target: 'membership',
        targetId: id,
        metadata: { role },
      },
      tx,
    );
    const key = `member:${id}:v${version}`;
    await this.notifier.tell(tx, {
      familyId,
      userIds: [userId],
      kind: removed ? 'member.removedYou' : 'member.youLeft',
      params: {
        membershipId: id,
        ...(canExport && { exportUntil: canExport.toISOString() }),
      },
      key: `${key}:ended`,
      mail: canExport ? 'accessEndedExport' : 'accessEnded',
      date: canExport ?? undefined,
    });
    // Parents already heard about a parent from `MembershipEnd`.
    if (role === 'PARENT') return;
    await this.notifier.tell(tx, {
      familyId,
      userIds: await this.notifier.parents(tx, familyId, actorUserId),
      kind: removed ? 'member.removed' : 'member.left',
      params: { membershipId: id, role },
      key: `${key}:others`,
    });
  }

  private async assertMayEndParent(
    tx: Tx,
    familyId: string,
    actor: Actor,
    targetId: string,
  ): Promise<void> {
    if (!actor.isOwner) throw new ApiError('FORBIDDEN');
    const protection = await protectedFormerOwner(tx, familyId, actor.id);
    if (protection?.membershipId === targetId) throw new ApiError('FORBIDDEN');
  }

  /** Revoking and shortening always work; giving access needs what the role costs. */
  private async assertPlanAllows(
    tx: Tx,
    familyId: string,
    target: Membership,
    role: Role,
    expiresAt: Date | null,
  ): Promise<void> {
    if (role === 'PARENT') {
      if (target.role === 'PARENT') return;
      const parents = await tx.membership.count({
        where: { familyId, role: 'PARENT', status: 'ACTIVE' },
      });
      await this.plans.assert(
        familyId,
        { operation: 'update', plan: 'ANY', quota: { kind: 'parents', count: parents } },
        tx,
      );
      return;
    }
    const shortened =
      role === target.role &&
      expiresAt !== null &&
      (target.expiresAt === null || expiresAt < target.expiresAt);
    if (shortened) return;
    const feature = role === 'NANNY' ? 'nannyAccess' : 'relativeAccess';
    await this.plans.assert(familyId, { operation: 'update', plan: planModeFor(feature) }, tx);
  }

  private async target(db: Tx | PrismaService, familyId: string, id: string) {
    const row = await db.membership.findFirst({ where: { id, familyId, status: 'ACTIVE' } });
    if (!row) throw new ApiError('NOT_FOUND');
    return row;
  }

  /** One change of members at a time per family, by someone who still may make it. */
  private locked<T>(
    familyId: string,
    userId: string,
    permission: 'members.manage' | 'family.leave',
    run: (tx: Tx, actor: Actor) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(
      async (tx) => {
        await allowLongStatements(tx, END_LIMITS);
        await this.plans.lockFamily(tx, familyId);
        return run(tx, await currentMember(tx, familyId, userId, permission));
      },
      { timeout: END_TIMEOUT_MS },
    );
  }

  private async view(row: Membership): Promise<Member> {
    const cipher = await this.crypto.forFamily(row.familyId);
    return {
      id: row.id,
      userId: row.userId,
      displayName: cipher.decryptOptional(
        { table: 'memberships', column: 'displayNameEnc', rowId: row.id },
        row.displayNameEnc,
      ),
      role: row.role,
      isOwner: row.isOwner,
      expiresAt: row.expiresAt?.toISOString() ?? null,
      expired: row.expiresAt !== null && row.expiresAt <= new Date(),
      version: row.version,
      joinedAt: row.createdAt.toISOString(),
    };
  }
}

/** The end of access after a change; `sent` is undefined when the request leaves it alone. */
function newExpiry(target: Membership, role: Role, sent: string | null | undefined): Date | null {
  if (role === 'PARENT') {
    if (sent) throw invalid('accessExpiresAt', 'invalid');
    return null;
  }
  // A parent has no term to keep.
  const kept = target.role === 'PARENT' ? null : target.expiresAt;
  const expiresAt = sent === undefined ? kept : sent === null ? null : new Date(sent);
  if (sent && expiresAt! <= new Date()) throw invalid('accessExpiresAt', 'invalid_date');
  if (role === 'NANNY' && (!expiresAt || (role !== target.role && expiresAt <= new Date()))) {
    throw invalid('accessExpiresAt', 'required');
  }
  return expiresAt;
}
