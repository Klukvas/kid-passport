import { Inject, Injectable, Logger } from '@nestjs/common';
import { JobHandler } from '../../core/jobs/job-handler.js';
import { JobsService } from '../../core/jobs/jobs.service.js';
import { describeError } from '../../core/logging/redact.js';
import { PrismaService, type Tx } from '../../core/prisma/prisma.service.js';
import { STORAGE, type Storage } from '../../core/storage/storage.js';

/** An upload that has not finished within this time is given up. */
export const STALE_UPLOAD_MS = 3_600_000;

@Injectable()
export class FileCleanup {
  private readonly logger = new Logger('Files');

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    @Inject(STORAGE) private readonly storage: Storage,
  ) {}

  /** For a new upload, in the transaction of its row: gives it up if it never finishes. */
  async expectUpload(tx: Tx, fileId: string): Promise<void> {
    await this.jobs.enqueue(
      {
        kind: 'files.delete',
        dedupeKey: `file:${fileId}:stale`,
        payload: { fileId },
        runAt: new Date(Date.now() + STALE_UPLOAD_MS + 60_000),
      },
      tx,
    );
  }

  /**
   * Detaches the photo of a child and returns its file id. The caller holds the family lock and
   * discards the file after the commit; the job does it if that does not happen.
   */
  async releasePhoto(tx: Tx, familyId: string, childId: string): Promise<string | null> {
    const child = await tx.child.findFirst({
      where: { id: childId, familyId },
      select: { id: true, photo: true },
    });
    if (!child?.photo) return null;
    const { id, plainSize } = child.photo;
    await tx.child.update({ where: { id: child.id }, data: { photoFileId: null } });
    await tx.storedFile.update({ where: { id }, data: { status: 'DELETING' } });
    await tx.family.update({
      where: { id: familyId },
      data: { storageBytes: { decrement: plainSize } },
    });
    await this.jobs.enqueue(
      { kind: 'files.delete', dedupeKey: `file:${id}:delete`, payload: { fileId: id } },
      tx,
    );
    return id;
  }

  /**
   * Best effort, right away; what fails here is left to the job. Only an upload that never got
   * attached is given up here: after a commit that reported an error the file may be in use.
   * A released file is already marked for removal. With the row gone, e.g. with its family, only
   * `storageKey` still leads to the object.
   */
  async discard(fileId: string, storageKey?: string): Promise<void> {
    try {
      if (storageKey && !(await this.prisma.storedFile.findUnique({ where: { id: fileId } }))) {
        await this.storage.delete(storageKey);
        return;
      }
      await this.prisma.storedFile.updateMany({
        where: { id: fileId, status: 'UPLOADING' },
        data: { status: 'DELETING' },
      });
      await this.erase(fileId);
    } catch (error) {
      this.logger.error(describeError(error));
    }
  }

  @JobHandler('files.delete')
  async run(payload: unknown): Promise<void> {
    const { fileId } = payload as { fileId: string };
    await this.prisma.storedFile.updateMany({
      where: {
        id: fileId,
        status: 'UPLOADING',
        createdAt: { lt: new Date(Date.now() - STALE_UPLOAD_MS) },
      },
      data: { status: 'DELETING' },
    });
    await this.erase(fileId);
  }

  /** Object first, row second: a row without an object is harmless, the reverse is an orphan. */
  private async erase(fileId: string): Promise<void> {
    const file = await this.prisma.storedFile.findFirst({
      where: { id: fileId, status: 'DELETING' },
    });
    if (!file) return;
    await this.storage.delete(file.storageKey);
    await this.prisma.storedFile.deleteMany({ where: { id: file.id } });
  }
}
