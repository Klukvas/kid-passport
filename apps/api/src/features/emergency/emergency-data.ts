import { Injectable, type OnModuleInit } from '@nestjs/common';
import { ChildPurger, MembershipEnded } from '../../core/registries/registries.js';

/**
 * Contacts and links are not health data: a withdrawal leaves them. The end of a parent's
 * membership revokes every link, because that parent may still have one (plan 2.5).
 */
@Injectable()
export class EmergencyData implements OnModuleInit {
  constructor(
    private readonly purger: ChildPurger,
    private readonly ended: MembershipEnded,
  ) {}

  onModuleInit(): void {
    this.purger.register(async (tx, { familyId, childId }) => {
      await tx.emergencyLink.deleteMany({ where: { familyId, childId } });
      await tx.emergencyContact.deleteMany({ where: { familyId, childId } });
    });
    this.ended.register(async (tx, { familyId, role }) => {
      if (role !== 'PARENT') return;
      await tx.emergencyLink.updateMany({
        where: { familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });
  }
}
