import { Injectable, type OnModuleInit } from '@nestjs/common';
import { ChildPurger, ConsentEraser, type ErasureScope } from '../../core/registries/registries.js';
import { type Prisma } from '../../generated/prisma/client.js';
import { FileCleanup } from './file-cleanup.js';

const FIELDS = [
  {
    section: 'bloodGroup',
    value: 'bloodGroupEnc',
    setter: 'bloodConsentUserId',
    setAt: 'bloodGroupSetAt',
  },
  { section: 'notes', value: 'notesEnc', setter: 'notesConsentUserId', setAt: 'notesSetAt' },
] as const;
type Field = (typeof FIELDS)[number];

/** Blood group, notes and the photo of a child. */
@Injectable()
export class ChildData implements OnModuleInit {
  constructor(
    private readonly eraser: ConsentEraser,
    private readonly purger: ChildPurger,
    private readonly files: FileCleanup,
  ) {}

  onModuleInit(): void {
    for (const field of FIELDS) {
      this.eraser.register({
        kind: 'HEALTH_DATA',
        section: field.section,
        count: (db, scope) => db.child.count({ where: covered(scope, field) }),
        erase: async (tx, scope) => {
          const { count } = await tx.child.updateMany({
            where: covered(scope, field),
            data: { [field.value]: null, [field.setter]: null, [field.setAt]: null },
          });
          return count;
        },
      });
    }
    // The object itself is deleted by the cleanup job after the commit.
    this.purger.register(async (tx, { familyId, childId }) => {
      await this.files.releasePhoto(tx, familyId, childId);
    });
  }
}

/** `createdBefore` looks at when the value was last set, not at other edits of the child. */
const covered = (
  { familyId, consentUserId, createdBefore }: ErasureScope,
  { value, setter, setAt }: Field,
): Prisma.ChildWhereInput => ({
  familyId,
  [value]: { not: null },
  ...(consentUserId !== undefined && { [setter]: consentUserId }),
  ...(createdBefore && { [setAt]: { lt: createdBefore } }),
});
