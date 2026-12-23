import { Injectable, type OnModuleInit } from '@nestjs/common';
import { ChildPurger, ConsentEraser } from '../../core/registries/registries.js';
import { covered } from '../health/health-data.js';

/** Calendar marks, own entries and check-up marks alike. */
@Injectable()
export class VaccineData implements OnModuleInit {
  constructor(
    private readonly eraser: ConsentEraser,
    private readonly purger: ChildPurger,
  ) {}

  onModuleInit(): void {
    this.eraser.register({
      kind: 'HEALTH_DATA',
      section: 'vaccinations',
      count: (db, scope) => db.vaccineRecord.count({ where: covered(scope) }),
      erase: async (tx, scope) =>
        (await tx.vaccineRecord.deleteMany({ where: covered(scope) })).count,
    });
    this.purger.register(async (tx, { familyId, childId }) => {
      await tx.vaccineRecord.deleteMany({ where: { familyId, childId } });
    });
  }
}
