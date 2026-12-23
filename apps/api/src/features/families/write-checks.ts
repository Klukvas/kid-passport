import { can, ROW_LIMITS, type Permission } from '@kp/shared';
import { ApiError } from '../../core/http/errors.js';
import { type Tx } from '../../core/prisma/prisma.service.js';

/**
 * The membership as it is now, held until the end of the transaction: the guard read it before
 * any lock, so a removal or a role change may have been committed since. Call it after the family
 * row is locked (the order is family, then memberships). 404 once the membership has ended, like
 * any request of someone outside the family.
 */
export async function currentMember(
  tx: Tx,
  familyId: string,
  userId: string,
  permission: Permission,
) {
  await tx.$queryRaw`
    SELECT id FROM memberships
    WHERE "familyId" = ${familyId}::uuid AND "userId" = ${userId}::uuid FOR SHARE`;
  const membership = await tx.membership.findFirst({
    where: {
      familyId,
      userId,
      status: 'ACTIVE',
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      family: { status: { not: 'PURGING' } },
    },
    select: { id: true, role: true, isOwner: true },
  });
  if (!membership) throw new ApiError('NOT_FOUND');
  if (!can(membership, permission)) throw new ApiError('FORBIDDEN');
  return membership;
}

/** Refuses one row too many. `count` is read under the family lock. */
export function assertRoom(kind: keyof typeof ROW_LIMITS, count: number): void {
  if (count >= ROW_LIMITS[kind]) {
    throw new ApiError('CONFLICT', { fields: [{ path: kind, code: 'limit_reached' }] });
  }
}
