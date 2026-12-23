import { Injectable } from '@nestjs/common';
import { planLimits } from '@kp/config';
import { resolveAccess, type Entitlement, type FamilyState, type Resource } from '@kp/shared';
import { ApiError } from '../http/errors.js';
import { PrismaService, type Db, type Tx } from '../prisma/prisma.service.js';

export interface PlanState {
  entitlement: Entitlement;
  family: FamilyState;
}

@Injectable()
export class PlanService {
  constructor(private readonly prisma: PrismaService) {}

  /** Serialises counting and inserting for one family; call first inside the transaction. */
  async lockFamily(tx: Tx, familyId: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM families WHERE id = ${familyId}::uuid FOR UPDATE`;
  }

  async load(familyId: string, db: Db = this.prisma): Promise<PlanState> {
    const family = await db.family.findUniqueOrThrow({
      where: { id: familyId },
      select: {
        activeChildId: true,
        activeChildChangedAt: true,
        entitlement: { select: { accessUntil: true } },
        children: { select: { id: true, status: true, createdAt: true } },
      },
    });
    return {
      entitlement: {
        accessUntil: family.entitlement?.accessUntil ?? null,
        now: new Date(),
        limits: planLimits,
      },
      family: {
        activeChildId: family.activeChildId,
        activeChildChangedAt: family.activeChildChangedAt,
        children: family.children,
      },
    };
  }

  /** The same rules the guard applies; services call it for quotas, inside their transaction. */
  async assert(familyId: string, resource: Resource, db: Db = this.prisma): Promise<void> {
    const { entitlement, family } = await this.load(familyId, db);
    const decision = resolveAccess(entitlement, family, resource);
    if (!decision.allowed) throw new ApiError(decision.code);
  }
}
