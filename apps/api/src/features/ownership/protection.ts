import { type Db } from '../../core/prisma/prisma.service.js';

const PROTECTION_MS = 30 * 86_400_000;

/**
 * For 30 days after a recovery the new owner can neither exclude the former one nor ask to delete
 * the family (plan 2.5). Returns the protected membership, or null.
 */
export async function protectedFormerOwner(
  db: Db,
  familyId: string,
  ownerMembershipId: string,
): Promise<{ membershipId: string; until: Date } | null> {
  const transfer = await db.ownershipTransfer.findFirst({
    where: {
      familyId,
      kind: 'RECOVERY',
      status: 'COMPLETED',
      toMembershipId: ownerMembershipId,
      resolvedAt: { gt: new Date(Date.now() - PROTECTION_MS) },
    },
    orderBy: { resolvedAt: 'desc' },
  });
  if (!transfer) return null;
  return {
    membershipId: transfer.fromMembershipId,
    until: new Date(transfer.resolvedAt!.getTime() + PROTECTION_MS),
  };
}
