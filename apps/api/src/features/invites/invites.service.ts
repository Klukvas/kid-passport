import { randomInt, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { planModeFor } from '@kp/config';
import {
  INVITE_CODE_ALPHABET,
  INVITE_CODE_LENGTH,
  sectionsVisibleTo,
  type createInviteSchema,
  type Invite,
  type Role,
} from '@kp/shared';
import { type z } from 'zod';
import { AuditService } from '../../core/audit/audit.service.js';
import { PlanService } from '../../core/authz/plan.service.js';
import { hashToken, newToken } from '../../core/auth/tokens.js';
import { ENV, type Env } from '../../core/config/env.js';
import { AppHmac } from '../../core/crypto/app-hmac.js';
import { FamilyCryptoService } from '../../core/crypto/family-crypto.service.js';
import { ApiError } from '../../core/http/errors.js';
import { captureSignal } from '../../core/monitoring/monitoring.js';
import { PrismaService, type Db, type Tx } from '../../core/prisma/prisma.service.js';
import { addressSubject } from '../../core/rate-limit/address-subject.js';
import { RateLimiter } from '../../core/rate-limit/rate-limiter.js';
import { MembershipEnded } from '../../core/registries/registries.js';
import { type Invite as InviteRow } from '../../generated/prisma/client.js';
import { ReviewAccount } from '../auth/review-account.js';
import { currentMember } from '../families/write-checks.js';
import { FamilyNotifier } from '../members/family-notifier.js';

const HOUR = 3_600_000;
const PARENT_TTL_MS = 48 * HOUR;
const OTHER_TTL_MS = 7 * 24 * HOUR;
/** 128 bits. */
const TOKEN_BYTES = 16;

export type InviteSecret = { token: string } | { code: string };

const label = (rowId: string) => ({ table: 'invites', column: 'labelEnc', rowId });
const displayName = (rowId: string) => ({ table: 'memberships', column: 'displayNameEnc', rowId });

@Injectable()
export class InvitesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: FamilyCryptoService,
    private readonly hmac: AppHmac,
    private readonly plans: PlanService,
    private readonly audit: AuditService,
    private readonly limiter: RateLimiter,
    private readonly review: ReviewAccount,
    private readonly notifier: FamilyNotifier,
    private readonly ended: MembershipEnded,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async list(familyId: string): Promise<Invite[]> {
    const rows = await this.prisma.invite.findMany({
      where: { familyId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });
    return Promise.all(rows.map((row) => this.view(row)));
  }

  async create(familyId: string, userId: string, input: z.output<typeof createInviteSchema>) {
    await this.refuseReviewAccount(userId);
    const { role } = input;
    const now = new Date();
    const access = input.accessExpiresAt ? new Date(input.accessExpiresAt) : null;
    const problem =
      role === 'PARENT' && access
        ? 'invalid'
        : role === 'NANNY' && !access
          ? 'required'
          : access && access <= now
            ? 'invalid_date'
            : null;
    if (problem) {
      throw new ApiError('VALIDATION', {
        fields: [{ path: 'accessExpiresAt', code: problem }],
      });
    }
    await this.limiter.consume({
      action: 'invite-create',
      subject: familyId,
      limit: 20,
      windowSeconds: 86_400,
    });
    const cipher = await this.crypto.forFamily(familyId);
    const id = randomUUID();
    const token = newToken(TOKEN_BYTES);
    const code = Array.from(
      { length: INVITE_CODE_LENGTH },
      () => INVITE_CODE_ALPHABET[randomInt(INVITE_CODE_ALPHABET.length)],
    ).join('');
    const ttl = now.getTime() + (role === 'PARENT' ? PARENT_TTL_MS : OTHER_TTL_MS);

    const row = await this.prisma.$transaction(async (tx) => {
      await this.plans.lockFamily(tx, familyId);
      const actor = await currentMember(tx, familyId, userId, 'members.manage');
      await this.assertRoomFor(tx, familyId, role, 'create');
      const created = await tx.invite.create({
        data: {
          id,
          familyId,
          createdById: actor.id,
          role,
          accessExpiresAt: access,
          tokenHash: hashToken(token),
          codeHash: this.codeHash(code),
          labelEnc: cipher.encryptOptional(label(id), input.label),
          // An invitation does not outlive the access it gives.
          expiresAt: new Date(Math.min(ttl, access?.getTime() ?? ttl)),
          createdAt: now,
        },
      });
      await this.audit.record(
        {
          familyId,
          actorUserId: userId,
          actorRole: actor.role,
          action: 'MEMBER_INVITED',
          target: 'invite',
          targetId: id,
          metadata: { role },
        },
        tx,
      );
      return created;
    });
    const origin = new URL(this.env.PUBLIC_WEB_URL ?? 'http://localhost:3000').origin;
    return { invite: await this.view(row), code, token, url: `${origin}/i/${token}` };
  }

  async revoke(familyId: string, userId: string, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.plans.lockFamily(tx, familyId);
      const actor = await currentMember(tx, familyId, userId, 'members.manage');
      const row = await tx.invite.findFirst({ where: { id, familyId } });
      if (!row) throw new ApiError('NOT_FOUND');
      // Too late to revoke: the parent has to remove the member instead.
      if (row.acceptedAt) throw new ApiError('CONFLICT');
      if (row.revokedAt) return;
      await tx.invite.update({ where: { id: row.id }, data: { revokedAt: new Date() } });
      await this.audit.record(
        {
          familyId,
          actorUserId: userId,
          actorRole: actor.role,
          action: 'INVITE_REVOKED',
          target: 'invite',
          targetId: row.id,
        },
        tx,
      );
    });
  }

  async preview(secret: InviteSecret, userId: string, ip: string) {
    const invite = await this.lookup(secret, userId, ip);
    const cipher = await this.crypto.forFamily(invite.familyId);
    return {
      familyName: cipher.decryptOptional(
        { table: 'families', column: 'nameEnc', rowId: invite.familyId },
        invite.family.nameEnc,
      ),
      role: invite.role,
      accessExpiresAt: invite.accessExpiresAt?.toISOString() ?? null,
      expiresAt: invite.expiresAt.toISOString(),
      sections: sectionsVisibleTo(invite.role),
    };
  }

  async accept(secret: InviteSecret, userId: string, ip: string, name: string | null | undefined) {
    await this.refuseReviewAccount(userId);
    const found = await this.lookup(secret, userId, ip);
    const { familyId } = found;
    const cipher = await this.crypto.forFamily(familyId);
    return this.prisma.$transaction(async (tx) => {
      await this.plans.lockFamily(tx, familyId);
      // Again under the lock: revoked, used or orphaned in the meantime.
      const invite = await this.usable(tx, { id: found.id });
      const existing = await tx.membership.findUnique({
        where: { familyId_userId: { familyId, userId } },
      });
      const now = new Date();
      const current =
        existing?.status === 'ACTIVE' && (!existing.expiresAt || existing.expiresAt > now);
      // Their own invitation included: a role changes only on the members screen.
      if (current) throw new ApiError('CONFLICT');
      const { role, accessExpiresAt } = invite;
      await this.assertRoomFor(tx, familyId, role, 'update');

      const id = existing?.id ?? randomUUID();
      // A nanny whose term passed comes back under another role.
      if (existing?.status === 'ACTIVE' && existing.role !== role) {
        await this.ended.run(tx, { familyId, membershipId: id, userId, role: existing.role });
      }
      // The label is what a parent expected, not who holds the link: the name comes from them.
      if (!name && !existing?.displayNameEnc) {
        throw new ApiError('VALIDATION', { fields: [{ path: 'displayName', code: 'required' }] });
      }
      const data = {
        role,
        expiresAt: accessExpiresAt,
        ...(name && { displayNameEnc: cipher.encrypt(displayName(id), name) }),
      };
      // One row per person and family: the version only ever grows.
      const member = existing
        ? await tx.membership.update({
            where: { id },
            data: {
              ...data,
              status: 'ACTIVE',
              endedAt: null,
              version: { increment: 1 },
              ...(role === 'PARENT' && { exportUntil: null }),
            },
          })
        : await tx.membership.create({ data: { id, familyId, userId, ...data } });
      await tx.invite.update({ where: { id: invite.id }, data: { acceptedAt: now } });
      await this.audit.record(
        {
          familyId,
          actorUserId: userId,
          actorRole: role,
          action: 'MEMBER_JOINED',
          target: 'membership',
          targetId: id,
          metadata: { role },
        },
        tx,
      );
      await this.notifier.tell(tx, {
        familyId,
        userIds: await this.notifier.parents(tx, familyId, userId),
        kind: 'member.joined',
        params: { membershipId: id, role },
        key: `member:${id}:v${member.version}:joined`,
        mail: 'memberJoined',
      });
      return { familyId, role, accessExpiresAt: accessExpiresAt?.toISOString() ?? null };
    });
  }

  /** A second parent comes with every plan; other roles need theirs, on creation and on use. */
  private async assertRoomFor(
    tx: Tx,
    familyId: string,
    role: Role,
    operation: 'create' | 'update',
  ): Promise<void> {
    if (role !== 'PARENT') {
      const feature = role === 'NANNY' ? 'nannyAccess' : 'relativeAccess';
      return this.plans.assert(familyId, { operation, plan: planModeFor(feature) }, tx);
    }
    const count = await tx.membership.count({
      where: { familyId, role: 'PARENT', status: 'ACTIVE' },
    });
    await this.plans.assert(
      familyId,
      { operation, plan: 'ANY', quota: { kind: 'parents', count } },
      tx,
    );
  }

  /** Both ways in share the limits: 40 bits of a code are only safe while guessing is slow. */
  private async lookup(secret: InviteSecret, userId: string, ip: string) {
    await this.limiter.consume({
      action: 'invite-ip',
      subject: addressSubject(ip),
      limit: 30,
      windowSeconds: 3600,
    });
    await this.limiter.consume({
      action: 'invite-user',
      subject: userId,
      limit: 10,
      windowSeconds: 3600,
    });
    const where =
      'token' in secret
        ? { tokenHash: hashToken(secret.token) }
        : { codeHash: this.codeHash(secret.code) };
    try {
      return await this.usable(this.prisma, where);
    } catch (error) {
      const failures = await this.limiter.hit({
        action: 'invite-failure-total',
        subject: 'all',
        limit: 500,
        windowSeconds: 3600,
      });
      if (failures.count === 501) captureSignal('invite_failure_spike');
      throw error;
    }
  }

  /** Unknown, used, revoked, expired and orphaned invitations all look the same. */
  private async usable(
    db: Db,
    where:
      | { id: string }
      | { tokenHash: Uint8Array<ArrayBuffer> }
      | { codeHash: Uint8Array<ArrayBuffer> },
  ) {
    const now = new Date();
    const invite = await db.invite.findFirst({
      where: {
        ...where,
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
        OR: [{ accessExpiresAt: null }, { accessExpiresAt: { gt: now } }],
        family: { status: 'ACTIVE' },
        createdBy: { status: 'ACTIVE', role: 'PARENT' },
      },
      include: { family: { select: { nameEnc: true } } },
    });
    if (!invite) throw new ApiError('NOT_FOUND');
    return invite;
  }

  private async refuseReviewAccount(userId: string): Promise<void> {
    const { email } = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (this.review.isReviewEmail(email)) throw new ApiError('FORBIDDEN');
  }

  private codeHash(code: string) {
    return this.hmac.mac('invite-code', code);
  }

  private async view(row: InviteRow): Promise<Invite> {
    const cipher = await this.crypto.forFamily(row.familyId);
    return {
      id: row.id,
      role: row.role,
      label: cipher.decryptOptional(label(row.id), row.labelEnc),
      accessExpiresAt: row.accessExpiresAt?.toISOString() ?? null,
      expiresAt: row.expiresAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
    };
  }
}
