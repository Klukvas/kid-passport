import { randomBytes, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { type Request } from 'express';
import { PlanService } from '../../core/authz/plan.service.js';
import { FamilyCryptoService } from '../../core/crypto/family-crypto.service.js';
import { cipherSizeOf } from '../../core/crypto/file-stream.js';
import { ApiError } from '../../core/http/errors.js';
import { PrismaService, type Tx } from '../../core/prisma/prisma.service.js';
import { readEncrypted } from '../../core/storage/read-encrypted.js';
import { STORAGE, type Storage } from '../../core/storage/storage.js';
import { FileCleanup } from './file-cleanup.js';
import { receivePhoto } from './photo-upload.js';
import { currentMember } from '../families/write-checks.js';

@Injectable()
export class PhotoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: FamilyCryptoService,
    private readonly plans: PlanService,
    private readonly cleanup: FileCleanup,
    @Inject(STORAGE) private readonly storage: Storage,
  ) {}

  async open(familyId: string, childId: string) {
    const child = await this.prisma.child.findFirst({
      where: { id: childId, familyId },
      select: { photo: true },
    });
    const file = child?.photo;
    if (!file || file.purpose !== 'CHILD_PHOTO' || file.status !== 'READY') {
      throw new ApiError('NOT_FOUND');
    }
    const cipher = await this.crypto.forFamily(familyId);
    return {
      mimeType: file.mimeType,
      size: Number(file.plainSize),
      content: await readEncrypted(this.storage, cipher, file),
    };
  }

  /**
   * The row is written before the object, so that no object can exist without one: whatever
   * fails, the object is removed now or by the cleanup job.
   */
  async replace(
    familyId: string,
    childId: string,
    userId: string,
    request: Request,
  ): Promise<void> {
    const cipher = await this.crypto.forFamily(familyId);
    const id = randomUUID();
    const salt = new Uint8Array(randomBytes(32));
    const storageKey = randomUUID();
    const old = await receivePhoto(request, userId, async ({ mimeType, content, size }) => {
      await this.prisma.$transaction(async (tx) => {
        await tx.storedFile.create({
          data: { id, familyId, purpose: 'CHILD_PHOTO', storageKey, mimeType, salt },
        });
        await this.cleanup.expectUpload(tx, id);
      });
      try {
        await this.storage.put(storageKey, cipher.encryptFile(id, salt, content));
        return await this.prisma.$transaction((tx) =>
          this.attach(tx, { familyId, childId, userId }, id, size()),
        );
      } catch (error) {
        await this.cleanup.discard(id, storageKey);
        throw error;
      }
    });
    if (old) await this.cleanup.discard(old);
  }

  async remove(familyId: string, childId: string, userId: string): Promise<void> {
    const old = await this.prisma.$transaction(async (tx) => {
      await this.plans.lockFamily(tx, familyId);
      await currentMember(tx, familyId, userId, 'child.write');
      return this.cleanup.releasePhoto(tx, familyId, childId);
    });
    if (old) await this.cleanup.discard(old);
  }

  /** Returns the id of the replaced file. */
  private async attach(
    tx: Tx,
    { familyId, childId, userId }: { familyId: string; childId: string; userId: string },
    fileId: string,
    size: number,
  ) {
    await this.plans.lockFamily(tx, familyId);
    await currentMember(tx, familyId, userId, 'child.write');
    const child = await tx.child.findFirst({
      where: { id: childId, familyId, status: 'ACTIVE' },
    });
    // Deleted or archived while the upload was running.
    if (!child) throw new ApiError('NOT_FOUND');
    const old = await this.cleanup.releasePhoto(tx, familyId, childId);
    const { storageBytes } = await tx.family.findUniqueOrThrow({ where: { id: familyId } });
    // Only the size limit applies: a photo is not one of the counted documents.
    await this.plans.assert(
      familyId,
      {
        operation: 'update',
        plan: 'ANY',
        quota: { kind: 'documents', count: 0, usedBytes: Number(storageBytes), addedBytes: size },
      },
      tx,
    );
    const { count } = await tx.storedFile.updateMany({
      where: { id: fileId, status: 'UPLOADING' },
      data: { status: 'READY', plainSize: size, cipherSize: cipherSizeOf(size) },
    });
    // The cleanup job gave the upload up as abandoned.
    if (count !== 1) throw new ApiError('CONFLICT');
    await tx.child.update({ where: { id: child.id }, data: { photoFileId: fileId } });
    await tx.family.update({
      where: { id: familyId },
      data: { storageBytes: { increment: size } },
    });
    return old;
  }
}
