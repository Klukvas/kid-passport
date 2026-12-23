import { Injectable, type OnModuleInit } from '@nestjs/common';
import { ChildPurger, ConsentEraser, type ErasureScope } from '../../core/registries/registries.js';
import { HEALTH_KINDS, type HealthKind } from './health-items.service.js';

/**
 * Withdrawal and child deletion for the three lists. `createdBefore` looks at the creation date:
 * an edit after the withdrawal does not move a row out of its creator's consent.
 */
@Injectable()
export class HealthData implements OnModuleInit {
  constructor(
    private readonly eraser: ConsentEraser,
    private readonly purger: ChildPurger,
  ) {}

  onModuleInit(): void {
    for (const kind of Object.keys(HEALTH_KINDS) as HealthKind[]) {
      const { rows } = HEALTH_KINDS[kind];
      this.eraser.register({
        kind: 'HEALTH_DATA',
        section: kind,
        count: (db, scope) => rows(db).count({ where: covered(scope) }),
        erase: async (tx, scope) => (await rows(tx).deleteMany({ where: covered(scope) })).count,
      });
      this.purger.register(async (tx, scope) => {
        await rows(tx).deleteMany({ where: { ...scope } });
      });
    }
  }
}

export const covered = ({ familyId, consentUserId, createdBefore }: ErasureScope) => ({
  familyId,
  ...(consentUserId !== undefined && { consentUserId }),
  ...(createdBefore && { createdAt: { lt: createdBefore } }),
});
