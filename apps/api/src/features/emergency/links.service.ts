import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { type EmergencyLink, type LINK_TTLS } from '@kp/shared';
import { AuditService } from '../../core/audit/audit.service.js';
import { PlanService } from '../../core/authz/plan.service.js';
import { hashToken, newToken } from '../../core/auth/tokens.js';
import { ENV, type Env } from '../../core/config/env.js';
import { FamilyCryptoService } from '../../core/crypto/family-crypto.service.js';
import { ApiError } from '../../core/http/errors.js';
import { type MembershipContext } from '../../core/http/request.js';
import { PrismaService, type Tx } from '../../core/prisma/prisma.service.js';
import { type EmergencyLink as LinkRow } from '../../generated/prisma/client.js';
import { assertRoom, currentMember } from '../families/write-checks.js';

const DAY = 86_400_000;
const TTL_MS: Record<(typeof LINK_TTLS)[number], number> = {
  '24h': DAY,
  '30d': 30 * DAY,
  '1y': 365 * DAY,
};
/** 128 bits (plan 2.9). */
const TOKEN_BYTES = 16;

const tokenField = (rowId: string) => ({ table: 'emergency_links', column: 'tokenEnc', rowId });

interface ChildScope {
  familyId: string;
  childId: string;
}

@Injectable()
export class LinksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: FamilyCryptoService,
    private readonly audit: AuditService,
    private readonly plans: PlanService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async list({ familyId, childId }: ChildScope): Promise<EmergencyLink[]> {
    const rows = await this.prisma.emergencyLink.findMany({
      where: { familyId, childId },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });
    return rows.map(view);
  }

  async create(
    { familyId }: MembershipContext,
    userId: string,
    childId: string,
    ttl: keyof typeof TTL_MS,
  ) {
    const cipher = await this.crypto.forFamily(familyId);
    const id = randomUUID();
    const token = newToken(TOKEN_BYTES);
    const row = await this.prisma.$transaction(async (tx) => {
      const { role } = await this.lock(tx, familyId, userId);
      const active = { familyId, childId, revokedAt: null, expiresAt: { gt: new Date() } };
      assertRoom('activeEmergencyLinks', await tx.emergencyLink.count({ where: active }));
      const created = await tx.emergencyLink.create({
        data: {
          id,
          familyId,
          childId,
          tokenHash: hashToken(token),
          tokenEnc: cipher.encrypt(tokenField(id), token),
          expiresAt: new Date(Date.now() + TTL_MS[ttl]),
          createdById: userId,
        },
      });
      await this.audit.record(
        {
          familyId,
          childId: created.childId,
          actorUserId: userId,
          actorRole: role,
          action: 'EMERGENCY_LINK_CREATED',
          target: 'emergencyLink',
          targetId: id,
        },
        tx,
      );
      return created;
    });
    return { ...view(row), ...this.address(token) };
  }

  /** The same link for the same QR code, only while it works. */
  async token({ familyId, childId }: ChildScope, id: string) {
    const row = await this.prisma.emergencyLink.findFirst({
      where: { id, familyId, childId, revokedAt: null, expiresAt: { gt: new Date() } },
    });
    if (!row) throw new ApiError('NOT_FOUND');
    const cipher = await this.crypto.forFamily(familyId);
    return this.address(cipher.decrypt(tokenField(row.id), row.tokenEnc));
  }

  async revoke(
    { familyId }: MembershipContext,
    userId: string,
    childId: string,
    id: string,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { role } = await this.lock(tx, familyId, userId);
      const row = await tx.emergencyLink.findFirst({ where: { id, familyId, childId } });
      if (!row) throw new ApiError('NOT_FOUND');
      const { count } = await tx.emergencyLink.updateMany({
        where: { id: row.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      // Already revoked: a repeated request is not a second event.
      if (count === 0) return;
      await this.audit.record(
        {
          familyId,
          childId: row.childId,
          actorUserId: userId,
          actorRole: role,
          action: 'EMERGENCY_LINK_REVOKED',
          target: 'emergencyLink',
          targetId: row.id,
        },
        tx,
      );
    });
  }

  private async lock(tx: Tx, familyId: string, userId: string) {
    await this.plans.lockFamily(tx, familyId);
    return currentMember(tx, familyId, userId, 'emergencyLink.manage');
  }

  private address(token: string) {
    const origin = new URL(this.env.PUBLIC_WEB_URL ?? 'http://localhost:3000').origin;
    return { token, url: `${origin}/e/${token}` };
  }
}

function view(row: LinkRow): EmergencyLink {
  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    revokedAt: row.revokedAt?.toISOString() ?? null,
    openCount: row.openCount,
    lastOpenedAt: row.lastOpenedAt?.toISOString() ?? null,
  };
}
