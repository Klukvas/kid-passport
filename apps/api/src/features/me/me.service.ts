import { createHash, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { planLimits } from '@kp/config';
import {
  effectiveActiveChildId,
  planOf,
  type FamilyEntitlement,
  type MeAccess,
  type putDeviceSchema,
  type updateMeSchema,
} from '@kp/shared';
import { type z } from 'zod';
import { FamilyCryptoService } from '../../core/crypto/family-crypto.service.js';
import { ApiError } from '../../core/http/errors.js';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import { type User } from '../../generated/prisma/client.js';

@Injectable()
export class MeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: FamilyCryptoService,
  ) {}

  find(userId: string): Promise<User> {
    return this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
  }

  async update(userId: string, input: z.output<typeof updateMeSchema>): Promise<User> {
    const { marketingOptIn, ...fields } = input;
    const current = await this.find(userId);
    return this.prisma.user.update({
      where: { id: userId },
      data: {
        ...fields,
        ...(marketingOptIn !== undefined && {
          marketingOptInAt: marketingOptIn ? (current.marketingOptInAt ?? new Date()) : null,
        }),
      },
    });
  }

  async access(userId: string): Promise<MeAccess['families']> {
    const memberships = await this.memberships(userId);
    return Promise.all(
      memberships.map(async ({ family, ...membership }) => ({
        familyId: family.id,
        name: family.nameEnc
          ? (await this.crypto.forFamily(family.id)).decrypt(
              { table: 'families', column: 'nameEnc', rowId: family.id },
              family.nameEnc,
            )
          : null,
        role: membership.role,
        isOwner: membership.isOwner,
        version: membership.version,
        expiresAt: membership.expiresAt?.toISOString() ?? null,
      })),
    );
  }

  async entitlements(userId: string): Promise<FamilyEntitlement[]> {
    const now = new Date();
    return (await this.memberships(userId)).map(({ family, role }) => {
      // Billing details are for parents only.
      const parent = role === 'PARENT';
      const accessUntil = family.entitlement?.accessUntil ?? null;
      const plan = planOf({ accessUntil, now });
      return {
        familyId: family.id,
        plan,
        accessUntil: parent ? (accessUntil?.toISOString() ?? null) : null,
        activeChildId: effectiveActiveChildId(
          {
            activeChildId: family.activeChildId,
            activeChildChangedAt: family.activeChildChangedAt,
            children: family.children,
          },
          now,
        ),
        multipleSubscriptions: parent ? (family.entitlement?.doubleSubscription ?? false) : null,
        limits: planLimits[plan],
      };
    });
  }

  /** One device per session; a push token belongs to whoever registered it last. */
  async putDevice(
    userId: string,
    sessionId: string,
    { platform, expoPushToken }: z.output<typeof putDeviceSchema>,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      // The guard ran before this lock: a revocation may have committed in between.
      const [session] = await tx.$queryRaw<{ revokedAt: Date | null }[]>`
        SELECT "revokedAt" FROM sessions WHERE id = ${sessionId}::uuid FOR UPDATE`;
      if (!session || session.revokedAt) throw new ApiError('SESSION_REVOKED');
      if (expoPushToken) {
        const lock = createHash('sha256').update(expoPushToken).digest('hex');
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock}, 0))`;
        await tx.device.deleteMany({ where: { expoPushToken, sessionId: { not: sessionId } } });
      }
      const data = {
        platform,
        expoPushToken,
        ...(expoPushToken !== undefined && { pushFailedAt: null }),
      };
      const device = await tx.device.findFirst({ where: { sessionId }, select: { id: true } });
      if (device) await tx.device.update({ where: { id: device.id }, data });
      else await tx.device.create({ data: { id: randomUUID(), userId, sessionId, ...data } });
    });
  }

  private memberships(userId: string) {
    return this.prisma.membership.findMany({
      where: {
        userId,
        status: 'ACTIVE',
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        family: { status: { not: 'PURGING' } },
      },
      include: {
        family: {
          include: {
            entitlement: true,
            children: { select: { id: true, status: true, createdAt: true } },
          },
        },
      },
      orderBy: { familyId: 'asc' },
    });
  }
}
