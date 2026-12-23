import { randomUUID } from 'node:crypto';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { type Tx } from '../../core/prisma/prisma.service.js';
import { MembershipEnded } from '../../core/registries/registries.js';
import { isDouble, ProjectionService } from './projection.service.js';

/**
 * What other features call inside their own transaction, with the family row already locked.
 */
@Injectable()
export class BillingHooks implements OnModuleInit {
  constructor(
    private readonly ended: MembershipEnded,
    private readonly projection: ProjectionService,
  ) {}

  onModuleInit(): void {
    // The plan stays with the family; a payer who left is told that the charges go on.
    this.ended.register(async (tx, { familyId, userId, role, membershipId }) => {
      if (role !== 'PARENT') return;
      const paid = await tx.subscription.findMany({
        where: { familyId, purchaserUserId: userId, status: { in: ['ACTIVE', 'PAST_DUE'] } },
      });
      for (const sub of paid) {
        await this.projection.tell(tx, familyId, 'payerLeft', {
          stamp: `${sub.externalSubscriptionId}:${membershipId}`,
          date: sub.accessUntil,
          mailTo: userId,
          source: sub.provider === 'CREEM' ? 'web' : 'store',
        });
      }
    });
  }

  /** Family deletion requested: stop the charges. Store subscriptions cannot be canceled by us. */
  async cancelForDeletion(tx: Tx, familyId: string): Promise<void> {
    const running = await tx.subscription.findMany({
      where: { familyId, provider: 'CREEM', status: { not: 'ENDED' } },
    });
    await tx.externalCancellation.createMany({
      data: running.map(({ externalSubscriptionId }) => ({
        id: randomUUID(),
        provider: 'CREEM' as const,
        externalSubscriptionId,
        entityId: familyId,
      })),
      skipDuplicates: true,
    });
  }

  /** The deletion was called off. What Creem already confirmed stays canceled until resumed. */
  async keepAfterAll(tx: Tx, familyId: string): Promise<void> {
    await tx.externalCancellation.deleteMany({ where: { entityId: familyId, confirmedAt: null } });
  }

  /** Ownership moved: the new owner learns that two subscriptions are charging the family. */
  async ownershipChanged(tx: Tx, familyId: string, newOwnerId: string): Promise<void> {
    const subs = await tx.subscription.findMany({ where: { familyId } });
    if (!isDouble(subs)) return;
    await this.projection.tell(tx, familyId, 'doubleSubscription', {
      stamp: `owner:${newOwnerId}`,
      date: null,
      mailTo: newOwnerId,
      source: 'web',
    });
  }
}
