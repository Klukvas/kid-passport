import { Injectable, type OnModuleInit } from '@nestjs/common';
import { JobHandler } from '../../core/jobs/job-handler.js';
import { JobsService } from '../../core/jobs/jobs.service.js';
import { PlanService } from '../../core/authz/plan.service.js';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import { ChildPurger, ConsentEraser, type ErasureScope } from '../../core/registries/registries.js';
import { type Prisma } from '../../generated/prisma/client.js';
import { STALE_UPLOAD_MS } from '../children/file-cleanup.js';
import { releaseFiles, removeDocuments } from './document-files.js';

const SWEEP_BATCH = 500;

/** Erasure of documents and the hourly sweep for what a failure may have left behind. */
@Injectable()
export class DocumentData implements OnModuleInit {
  constructor(
    private readonly eraser: ConsentEraser,
    private readonly purger: ChildPurger,
    private readonly prisma: PrismaService,
    private readonly plans: PlanService,
    private readonly jobs: JobsService,
  ) {}

  onModuleInit(): void {
    // DOCUMENT_PARSING has no eraser: a reading stores nothing, the consent check is the rule.
    this.eraser.register({
      kind: 'DOCUMENTS',
      section: 'documents',
      count: (db, scope) => db.document.count({ where: covered(scope) }),
      erase: async (tx, scope) =>
        (await removeDocuments(tx, scope.familyId, covered(scope))).length,
    });
    this.purger.register(async (tx, { familyId, childId }) => {
      await removeDocuments(tx, familyId, { childId });
    });
  }

  @JobHandler('documents.sweep', { every: 'hour' })
  async sweep(): Promise<void> {
    const before = new Date(Date.now() - STALE_UPLOAD_MS);
    // A finished file that lost its document, e.g. through a cascade.
    const ownerless = await this.prisma.storedFile.findMany({
      where: { purpose: 'DOCUMENT', status: 'READY', document: null, createdAt: { lt: before } },
      select: { id: true, familyId: true },
      take: SWEEP_BATCH,
    });
    for (const { id, familyId } of ownerless) {
      await this.prisma.$transaction(async (tx) => {
        await this.plans.lockFamily(tx, familyId);
        const files = await tx.storedFile.findMany({
          where: { id, status: 'READY', document: null },
          select: { id: true, plainSize: true },
        });
        await releaseFiles(tx, familyId, files);
      });
    }
    // Removals and abandoned uploads whose job has given up.
    const stuck = await this.prisma.storedFile.findMany({
      where: {
        purpose: { in: ['DOCUMENT', 'CHILD_PHOTO'] },
        status: { in: ['DELETING', 'UPLOADING'] },
        createdAt: { lt: new Date(before.getTime() - STALE_UPLOAD_MS) },
      },
      select: { id: true },
      take: SWEEP_BATCH,
    });
    const hour = Math.floor(Date.now() / 3_600_000);
    for (const { id } of stuck) {
      await this.jobs.enqueue({
        kind: 'files.delete',
        dedupeKey: `file:${id}:sweep:${hour}`,
        payload: { fileId: id },
      });
    }
    await this.prisma.downloadToken.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  }
}

const covered = ({
  familyId,
  consentUserId,
  createdBefore,
}: ErasureScope): Prisma.DocumentWhereInput => ({
  familyId,
  ...(consentUserId !== undefined && { consentUserId }),
  ...(createdBefore && { createdAt: { lt: createdBefore } }),
});
