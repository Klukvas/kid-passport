import { Injectable, type OnModuleInit } from '@nestjs/common';
import { ChildPurger, ConsentEraser, ConsentReassigner } from '../../core/registries/registries.js';
import { covered, handedOver } from '../health/health-data.js';

/** `createdBefore` looks at the creation date; later edits do not move a visit. */
@Injectable()
export class VisitData implements OnModuleInit {
  constructor(
    private readonly eraser: ConsentEraser,
    private readonly purger: ChildPurger,
    private readonly reassigner: ConsentReassigner,
  ) {}

  onModuleInit(): void {
    this.eraser.register({
      kind: 'HEALTH_DATA',
      section: 'visits',
      count: (db, scope) => db.visit.count({ where: covered(scope) }),
      erase: async (tx, scope) => (await tx.visit.deleteMany({ where: covered(scope) })).count,
    });
    this.reassigner.register({
      kind: 'HEALTH_DATA',
      section: 'visits',
      reassign: async (tx, handover) => (await tx.visit.updateMany(handedOver(handover))).count,
    });
    this.purger.register(async (tx, { familyId, childId }) => {
      await tx.visit.deleteMany({ where: { familyId, childId } });
    });
  }
}
