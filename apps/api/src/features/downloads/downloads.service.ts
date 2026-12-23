import { randomUUID } from 'node:crypto';
import { type Readable } from 'node:stream';
import { Inject, Injectable } from '@nestjs/common';
import { can, type DownloadTokenResponse } from '@kp/shared';
import { AuditService } from '../../core/audit/audit.service.js';
import { hashToken, newToken } from '../../core/auth/tokens.js';
import { FamilyCryptoService } from '../../core/crypto/family-crypto.service.js';
import { ApiError } from '../../core/http/errors.js';
import { type AuthContext } from '../../core/http/request.js';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import { readEncrypted } from '../../core/storage/read-encrypted.js';
import { STORAGE, type Storage } from '../../core/storage/storage.js';
import { titleField } from '../documents/documents.service.js';

export const DOWNLOAD_TTL_MS = 2 * 60_000;

export interface Download {
  title: string;
  mimeType: string;
  size: number;
  content: Readable;
}

@Injectable()
export class DownloadsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: FamilyCryptoService,
    private readonly audit: AuditService,
    @Inject(STORAGE) private readonly storage: Storage,
  ) {}

  /** Only the hash of the token is stored. */
  async issue(
    { familyId, childId }: { familyId: string; childId: string },
    { userId, sessionId }: AuthContext,
    documentId: string,
  ): Promise<DownloadTokenResponse> {
    const document = await this.prisma.document.findFirst({
      where: { id: documentId, familyId, childId, file: { status: 'READY' } },
      select: { fileId: true },
    });
    if (!document) throw new ApiError('NOT_FOUND');
    const token = newToken();
    const expiresAt = new Date(Date.now() + DOWNLOAD_TTL_MS);
    await this.prisma.downloadToken.create({
      data: {
        id: randomUUID(),
        tokenHash: hashToken(token),
        fileId: document.fileId,
        userId,
        sessionId,
        expiresAt,
      },
    });
    return { token, expiresAt: expiresAt.toISOString() };
  }

  /**
   * Spends the token, then repeats every check as of now: session, membership, role, document.
   * Every refusal looks the same.
   */
  async redeem(token: string): Promise<Download> {
    const refused = new ApiError('NOT_FOUND');
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw refused;
    const tokenHash = hashToken(token);
    const now = new Date();
    // One statement decides which of two concurrent uses wins.
    const spent = await this.prisma.downloadToken.updateMany({
      where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (spent.count !== 1) throw refused;
    const row = await this.prisma.downloadToken.findUnique({
      where: { tokenHash },
      include: {
        session: true,
        user: { select: { purgingAt: true } },
        file: {
          include: { document: { include: { child: { select: { status: true } } } } },
        },
      },
    });
    const document = row?.file.document;
    if (
      !row ||
      !document ||
      row.session.userId !== row.userId ||
      row.session.revokedAt ||
      row.session.expiresAt <= now ||
      row.user.purgingAt ||
      row.file.status !== 'READY' ||
      row.file.purpose !== 'DOCUMENT' ||
      !['ACTIVE', 'ARCHIVED'].includes(document.child.status)
    ) {
      throw refused;
    }
    const { familyId, childId } = document;
    const membership = await this.prisma.membership.findFirst({
      where: {
        userId: row.userId,
        familyId,
        status: 'ACTIVE',
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        family: { status: { not: 'PURGING' } },
      },
      select: { role: true, isOwner: true },
    });
    if (!membership || !can(membership, 'documents.read')) throw refused;
    const cipher = await this.crypto.forFamily(familyId);
    const content = await readEncrypted(this.storage, cipher, row.file);
    try {
      // Before the first byte: a download that is not recorded does not happen.
      await this.audit.record({
        familyId,
        childId,
        actorUserId: row.userId,
        actorRole: membership.role,
        action: 'DOCUMENT_DOWNLOADED',
        target: 'document',
        targetId: document.id,
      });
      return {
        title: cipher.decrypt(titleField(document.id), document.titleEnc),
        mimeType: row.file.mimeType,
        size: Number(row.file.plainSize),
        content,
      };
    } catch (error) {
      content.destroy();
      throw error;
    }
  }
}
