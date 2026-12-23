import { Injectable, type OnModuleInit } from '@nestjs/common';
import { ChildPurger } from '../../core/registries/registries.js';

/**
 * Calendar notifications of a deleted child; their dose rows go with them. Scheduled jobs need
 * no cleanup: they re-read the database and find nothing.
 */
@Injectable()
export class ReminderData implements OnModuleInit {
  constructor(private readonly purger: ChildPurger) {}

  onModuleInit(): void {
    this.purger.register(async (tx, { familyId, childId }) => {
      await tx.reminderDelivery.deleteMany({
        where: {
          familyId,
          OR: [
            { occurrence: { startsWith: `vaccines:${childId}:` } },
            { occurrence: { startsWith: `checkups:${childId}:` } },
          ],
        },
      });
      await tx.reminderDeliveryDose.deleteMany({ where: { familyId, childId } });
    });
  }
}
