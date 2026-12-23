import { Injectable, type OnModuleInit } from '@nestjs/common';
import {
  ChildPurger,
  ConsentEraser,
  ConsentReassigner,
  type ErasureScope,
} from '../../core/registries/registries.js';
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
    private readonly reassigner: ConsentReassigner,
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
        ids: async (db, scope) =>
          (await db.child.findMany({ where: covered(scope, field), select: { id: true } })).map(
            (child) => child.id,
          ),
      });
      this.reassigner.register({
        kind: 'HEALTH_DATA',
        section: field.section,
        reassign: async (tx, { familyId, from, to, ids }) => {
          const { count } = await tx.child.updateMany({
            where: { familyId, [field.setter]: from, ...(ids && { id: { in: ids } }) },
            data: { [field.setter]: to },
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
  { familyId, consentUserId, createdBefore, ids }: ErasureScope,
  { value, setter, setAt }: Field,
): Prisma.ChildWhereInput => ({
  familyId,
  ...(ids && { id: { in: ids } }),
  [value]: { not: null },
  ...(consentUserId !== undefined && { [setter]: consentUserId }),
  ...(createdBefore && { [setAt]: { lt: createdBefore } }),
});
