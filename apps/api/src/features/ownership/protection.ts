import { randomUUID } from 'node:crypto';
import { type Db, type Tx } from '../../core/prisma/prisma.service.js';
import { type FamilyNotifier } from '../members/family-notifier.js';

const PROTECTION_MS = 30 * 86_400_000;
const EXPORT_MS = 14 * 86_400_000;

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

/**
 * Before the new owner's withdrawal erases anything during the protection, the former owner gets a
 * snapshot: the erasure waits for it like for the one of a removed parent.
 */
export async function snapshotForFormerOwner(
  tx: Tx,
  notifier: FamilyNotifier,
  owner: { familyId: string; membershipId: string },
  consentId: string,
): Promise<void> {
  const { familyId } = owner;
  const protection = await protectedFormerOwner(tx, familyId, owner.membershipId);
  if (!protection) return;
  const former = await tx.membership.findFirst({
    where: { id: protection.membershipId, status: 'ACTIVE', role: 'PARENT' },
  });
  if (!former) return;
  const queued = await tx.exportRequest.count({
    where: { familyId, requestedBy: former.userId, reason: 'PARENT_REMOVED', status: 'QUEUED' },
  });
  if (queued > 0) return;
  const exportUntil = new Date(Date.now() + EXPORT_MS);
  await tx.exportRequest.create({
    data: { id: randomUUID(), familyId, requestedBy: former.userId, reason: 'PARENT_REMOVED' },
  });
  // The download goes by this date, not by the membership (plan 4).
  await tx.membership.update({ where: { id: former.id }, data: { exportUntil } });
  await notifier.tell(tx, {
    familyId,
    userIds: [former.userId],
    kind: 'ownership.snapshot',
    params: { exportUntil: exportUntil.toISOString() },
    key: `consent:${consentId}:snapshot`,
    mail: 'snapshotRequested',
    date: exportUntil,
  });
}
