import { Injectable } from '@nestjs/common';
import { type AuditPage } from '@kp/shared';
import { FamilyCryptoService } from '../../core/crypto/family-crypto.service.js';
import { PrismaService } from '../../core/prisma/prisma.service.js';

export const AUDIT_PAGE = 50;

@Injectable()
export class AuditLogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: FamilyCryptoService,
  ) {}

  /** Newest first. The log holds ids and enum values only; names are looked up here. */
  async page(familyId: string, cursor: string | undefined): Promise<AuditPage> {
    const rows = await this.prisma.auditLog.findMany({
      where: { familyId, ...(cursor && { id: { lt: BigInt(cursor) } }) },
      orderBy: { id: 'desc' },
      take: AUDIT_PAGE + 1,
    });
    const shown = rows.slice(0, AUDIT_PAGE);
    // Ended memberships too: what someone did stays theirs.
    const members = await this.prisma.membership.findMany({
      where: { familyId, userId: { in: shown.flatMap((r) => r.actorUserId ?? []) } },
      select: { id: true, userId: true, displayNameEnc: true },
    });
    const cipher = await this.crypto.forFamily(familyId);
    const actors = new Map(
      members.map((member) => [
        member.userId,
        {
          membershipId: member.id,
          displayName: cipher.decryptOptional(
            { table: 'memberships', column: 'displayNameEnc', rowId: member.id },
            member.displayNameEnc,
          ),
        },
      ]),
    );
    return {
      entries: shown.map((row) => ({
        id: String(row.id),
        createdAt: row.createdAt.toISOString(),
        action: row.action,
        target: row.target,
        targetId: row.targetId,
        childId: row.childId,
        actor: row.actorUserId
          ? {
              ...(actors.get(row.actorUserId) ?? { membershipId: null, displayName: null }),
              role: row.actorRole,
            }
          : null,
        metadata: row.metadata as Record<string, string> | null,
      })),
      nextCursor: rows.length > AUDIT_PAGE ? String(shown.at(-1)!.id) : null,
    };
  }
}
