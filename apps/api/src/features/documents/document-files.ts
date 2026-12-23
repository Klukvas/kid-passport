import { randomUUID } from 'node:crypto';
import { type Prisma } from '../../generated/prisma/client.js';
import { type Tx } from '../../core/prisma/prisma.service.js';

/** A document file that is referenced by nothing any more, or is about to be. */
export interface ReleasedFile {
  id: string;
  plainSize: bigint;
}

/**
 * Deletes the matching documents and hands their files to the cleanup job, in the caller's
 * transaction. The caller holds the family row lock. Returns the ids of the released files.
 */
export async function removeDocuments(
  tx: Tx,
  familyId: string,
  where: Prisma.DocumentWhereInput,
): Promise<string[]> {
  const rows = await tx.document.findMany({
    where: { ...where, familyId },
    select: { id: true, file: { select: { id: true, plainSize: true } } },
  });
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  // The one reference without a cascade; attachments to visits go with the document.
  await tx.vaccineRecord.updateMany({
    where: { familyId, documentId: { in: ids } },
    data: { documentId: null },
  });
  await tx.document.deleteMany({ where: { id: { in: ids }, familyId } });
  return releaseFiles(
    tx,
    familyId,
    rows.map((row) => row.file),
  );
}

export async function releaseFiles(
  tx: Tx,
  familyId: string,
  files: ReleasedFile[],
): Promise<string[]> {
  const ids = files.map((file) => file.id);
  if (ids.length === 0) return ids;
  await tx.storedFile.updateMany({
    where: { id: { in: ids }, familyId },
    data: { status: 'DELETING' },
  });
  const bytes = files.reduce((sum, file) => sum + file.plainSize, 0n);
  await tx.family.update({
    where: { id: familyId },
    data: { storageBytes: { decrement: bytes } },
  });
  // The same job and key as `FileCleanup` uses for a released photo.
  await tx.job.createMany({
    data: ids.map((fileId) => ({
      id: randomUUID(),
      kind: 'files.delete',
      dedupeKey: `file:${fileId}:delete`,
      payload: { fileId },
      runAt: new Date(),
    })),
    skipDuplicates: true,
  });
  return ids;
}
