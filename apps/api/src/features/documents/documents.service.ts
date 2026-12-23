import { randomBytes, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  DOCUMENT_FIELDS,
  DOCUMENT_FILE_FIELD,
  DOCUMENT_MIME_TYPES,
  documentFieldsSchema,
  DOCUMENTS_PER_FAMILY,
  isChildWritable,
  planOf,
  type DocumentItem,
  type documentListQuerySchema,
  type DocumentList,
  type updateDocumentSchema,
} from '@kp/shared';
import { type Request } from 'express';
import { type z } from 'zod';
import { setImmediate } from 'node:timers/promises';
import { PlanService } from '../../core/authz/plan.service.js';
import { Slots } from '../../core/concurrency/slots.js';
import { FamilyCryptoService, type FamilyCipher } from '../../core/crypto/family-crypto.service.js';
import { cipherSizeOf } from '../../core/crypto/file-stream.js';
import { ApiError } from '../../core/http/errors.js';
import { toFieldErrors } from '../../core/http/field-errors.js';
import { PrismaService, type Tx } from '../../core/prisma/prisma.service.js';
import { RateLimiter } from '../../core/rate-limit/rate-limiter.js';
import { receiveFile } from '../../core/storage/file-upload.js';
import { STORAGE, type Storage } from '../../core/storage/storage.js';
import { type Prisma } from '../../generated/prisma/client.js';
import { FileCleanup } from '../children/file-cleanup.js';
import { ConsentsService } from '../consents/consents.service.js';
import { currentMember } from '../families/write-checks.js';
import { removeDocuments } from './document-files.js';
import { foldForSearch } from './search.js';

interface ChildScope {
  familyId: string;
  childId: string;
}
type ListQuery = z.output<typeof documentListQuerySchema>;
type Changes = z.output<typeof updateDocumentSchema>;

const include = { file: { select: { mimeType: true, plainSize: true } } } as const;
type Row = Prisma.DocumentGetPayload<{ include: typeof include }>;

const ACCEPTED: ReadonlySet<string> = new Set(DOCUMENT_MIME_TYPES);
/** Newest first; the id decides between documents of the same millisecond. */
const ORDER = [{ createdAt: 'desc' }, { id: 'desc' }] as const;

const SEARCHES_PER_MINUTE = 60;
/** Titles compared before other requests get their turn. */
const YIELD_EVERY = 50;
const searches = new Slots({ perKey: 1, total: 4, waitMs: 10_000 });

export const titleField = (rowId: string) => ({ table: 'documents', column: 'titleEnc', rowId });
const asDate = (value: string | null | undefined) =>
  value === undefined ? undefined : value === null ? null : new Date(`${value}T00:00:00Z`);
const isoDate = (value: Date | null) => value?.toISOString().slice(0, 10) ?? null;

@Injectable()
export class DocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: FamilyCryptoService,
    private readonly plans: PlanService,
    private readonly consents: ConsentsService,
    private readonly cleanup: FileCleanup,
    private readonly limiter: RateLimiter,
    @Inject(STORAGE) private readonly storage: Storage,
  ) {}

  /**
   * Titles are encrypted, so a search reads the titles that pass the other filters and compares
   * them here; only the rows of the page are loaded in full.
   */
  async list(familyId: string, userId: string, query: ListQuery): Promise<DocumentList> {
    const { childId, category, from, to, q, cursor, limit } = query;
    const where: Prisma.DocumentWhereInput = {
      familyId,
      childId,
      category,
      child: { status: { in: ['ACTIVE', 'ARCHIVED'] } },
      ...((from || to) && { documentOn: { gte: asDate(from)!, lte: asDate(to)! } }),
      ...(cursor && after(cursor)),
    };
    const cipher = await this.crypto.forFamily(familyId);
    const needle = foldForSearch(q ?? '');
    let rows: Row[];
    if (needle) {
      await this.limiter.consume({
        action: 'document-search',
        subject: userId,
        limit: SEARCHES_PER_MINUTE,
        windowSeconds: 60,
      });
      const found = await searches.run(familyId, () => this.search(where, cipher, needle, limit));
      rows = await this.prisma.document.findMany({
        where: { id: { in: found }, familyId },
        include,
        orderBy: [...ORDER],
      });
    } else {
      rows = await this.prisma.document.findMany({
        where,
        include,
        orderBy: [...ORDER],
        take: limit + 1,
      });
    }
    const page = rows.slice(0, limit);
    const editable = await this.editability(familyId);
    return {
      documents: page.map((row) => view(row, cipher, editable(row))),
      nextCursor: rows.length > limit ? cursorOf(page.at(-1)!) : null,
    };
  }

  /** Ids of the first `limit` matches and one more. */
  private async search(
    where: Prisma.DocumentWhereInput,
    cipher: FamilyCipher,
    needle: string,
    limit: number,
  ): Promise<string[]> {
    const titles = await this.prisma.document.findMany({
      where,
      select: { id: true, titleEnc: true },
      orderBy: [...ORDER],
    });
    const found: string[] = [];
    for (const [i, { id, titleEnc }] of titles.entries()) {
      if (i > 0 && i % YIELD_EVERY === 0) await setImmediate();
      if (!foldForSearch(cipher.decrypt(titleField(id), titleEnc)).includes(needle)) continue;
      if (found.push(id) > limit) break;
    }
    return found;
  }

  async read({ familyId, childId }: ChildScope, id: string): Promise<DocumentItem> {
    const row = await this.prisma.document.findFirst({
      where: { id, familyId, childId },
      include,
    });
    if (!row) throw new ApiError('NOT_FOUND');
    const editable = await this.editability(familyId);
    return view(row, await this.crypto.forFamily(familyId), editable(row));
  }

  /**
   * The file row is written before the object, so that no object can exist without one; the
   * document appears together with the finished file or not at all.
   */
  async upload(scope: ChildScope, userId: string, request: Request): Promise<DocumentItem> {
    const { familyId } = scope;
    const cipher = await this.crypto.forFamily(familyId);
    const fileId = randomUUID();
    const documentId = randomUUID();
    const salt = new Uint8Array(randomBytes(32));
    const storageKey = randomUUID();
    const rules = {
      owner: userId,
      file: DOCUMENT_FILE_FIELD,
      fields: DOCUMENT_FIELDS,
      accepts: (mimeType: string) => ACCEPTED.has(mimeType),
    };
    await receiveFile(request, rules, async ({ mimeType, fields, content, size }) => {
      const parsed = documentFieldsSchema.safeParse(fields);
      if (!parsed.success) {
        throw new ApiError('VALIDATION', { fields: toFieldErrors(parsed.error, fields) });
      }
      const input = parsed.data;
      // Refuses early what would be refused after the transfer anyway; `attach` decides.
      await this.prisma.$transaction((tx) => this.admit(tx, scope, userId, 0));
      await this.prisma.$transaction(async (tx) => {
        await tx.storedFile.create({
          data: { id: fileId, familyId, purpose: 'DOCUMENT', storageKey, mimeType, salt },
        });
        await this.cleanup.expectUpload(tx, fileId);
      });
      try {
        await this.storage.put(storageKey, cipher.encryptFile(fileId, salt, content));
        await this.prisma.$transaction(async (tx) => {
          const bytes = size();
          await this.admit(tx, scope, userId, bytes);
          const { count } = await tx.storedFile.updateMany({
            where: { id: fileId, status: 'UPLOADING' },
            data: { status: 'READY', plainSize: bytes, cipherSize: cipherSizeOf(bytes) },
          });
          // The cleanup job gave the upload up as abandoned.
          if (count !== 1) throw new ApiError('CONFLICT');
          await tx.document.create({
            data: {
              id: documentId,
              ...scope,
              fileId,
              titleEnc: cipher.encrypt(titleField(documentId), input.title),
              category: input.category,
              documentOn: asDate(input.documentOn),
              consentUserId: userId,
            },
          });
          await tx.family.update({
            where: { id: familyId },
            data: { storageBytes: { increment: bytes } },
          });
        });
      } catch (error) {
        await this.cleanup.discard(fileId, storageKey);
        throw error;
      }
    });
    return this.read(scope, documentId);
  }

  async update(
    scope: ChildScope,
    userId: string,
    id: string,
    changes: Changes,
  ): Promise<DocumentItem> {
    const { familyId } = scope;
    const cipher = await this.crypto.forFamily(familyId);
    await this.prisma.$transaction(async (tx) => {
      await this.plans.lockFamily(tx, familyId);
      await currentMember(tx, familyId, userId, 'documents.write');
      await this.consents.assertGranted(tx, familyId, userId, 'DOCUMENTS');
      const row = await tx.document.findFirst({ where: { id, ...scope } });
      if (!row) throw new ApiError('NOT_FOUND');
      const rank = await tx.document.count({
        where: {
          familyId,
          OR: [
            { createdAt: { lt: row.createdAt } },
            { createdAt: row.createdAt, id: { lt: row.id } },
          ],
        },
      });
      await this.plans.assert(
        familyId,
        { operation: 'update', plan: 'ANY', quota: { kind: 'documentEdit', rank } },
        tx,
      );
      await tx.document.update({
        where: { id: row.id },
        data: {
          ...(changes.title !== undefined && {
            titleEnc: cipher.encrypt(titleField(row.id), changes.title),
          }),
          category: changes.category,
          documentOn: asDate(changes.documentOn),
        },
      });
    });
    return this.read(scope, id);
  }

  async remove({ familyId, childId }: ChildScope, userId: string, id: string): Promise<void> {
    const files = await this.prisma.$transaction(async (tx) => {
      await this.plans.lockFamily(tx, familyId);
      await currentMember(tx, familyId, userId, 'documents.write');
      const released = await removeDocuments(tx, familyId, { id, childId });
      if (released.length === 0) throw new ApiError('NOT_FOUND');
      return released;
    });
    // Right away; the job does it if this does not happen.
    for (const fileId of files) await this.cleanup.discard(fileId);
  }

  /**
   * One more document of this size, under the family lock: the role, the consent, the child and
   * the limits as they are now. Photos are counted under the same lock.
   */
  private async admit(
    tx: Tx,
    { familyId, childId }: ChildScope,
    userId: string,
    bytes: number,
  ): Promise<void> {
    await this.plans.lockFamily(tx, familyId);
    await currentMember(tx, familyId, userId, 'documents.write');
    await this.consents.assertGranted(tx, familyId, userId, 'DOCUMENTS');
    const child = await tx.child.findFirst({ where: { id: childId, familyId } });
    if (child?.status === 'ARCHIVED') throw new ApiError('CHILD_READ_ONLY');
    if (child?.status !== 'ACTIVE') throw new ApiError('NOT_FOUND');
    const count = await tx.document.count({ where: { familyId } });
    if (count >= DOCUMENTS_PER_FAMILY) {
      throw new ApiError('CONFLICT', { fields: [{ path: 'documents', code: 'limit_reached' }] });
    }
    const { storageBytes } = await tx.family.findUniqueOrThrow({ where: { id: familyId } });
    await this.plans.assert(
      familyId,
      {
        operation: 'create',
        plan: 'RW',
        childId,
        quota: { kind: 'documents', count, usedBytes: Number(storageBytes), addedBytes: bytes },
      },
      tx,
    );
  }

  /** Which documents the plan still lets one edit. */
  private async editability(familyId: string) {
    const { entitlement, family } = await this.plans.load(familyId);
    const limit = entitlement.limits[planOf(entitlement)].documents;
    const first =
      limit === null
        ? null
        : new Set(
            (
              await this.prisma.document.findMany({
                where: { familyId },
                select: { id: true },
                orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
                take: limit,
              })
            ).map((row) => row.id),
          );
    return ({ id, childId }: { id: string; childId: string }) =>
      isChildWritable(entitlement, family, childId) && (first === null || first.has(id));
  }
}

const cursorOf = ({ createdAt, id }: { createdAt: Date; id: string }) =>
  Buffer.from(`${createdAt.getTime()}.${id}`).toString('base64url');

function after(cursor: string): Prisma.DocumentWhereInput {
  const match = /^(\d{1,15})\.([0-9a-f-]{36})$/.exec(
    Buffer.from(cursor, 'base64url').toString('latin1'),
  );
  const createdAt = new Date(Number(match?.[1]));
  if (!match || Number.isNaN(createdAt.getTime())) {
    throw new ApiError('VALIDATION', { fields: [{ path: 'cursor', code: 'invalid' }] });
  }
  return { OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: match[2]! } }] };
}

function view(row: Row, cipher: FamilyCipher, editable: boolean): DocumentItem {
  return {
    id: row.id,
    childId: row.childId,
    title: cipher.decrypt(titleField(row.id), row.titleEnc),
    category: row.category,
    documentOn: isoDate(row.documentOn),
    mimeType: row.file.mimeType as DocumentItem['mimeType'],
    size: Number(row.file.plainSize),
    createdAt: row.createdAt.toISOString(),
    editable,
  };
}
