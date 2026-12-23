import { createHash } from 'node:crypto';
import { buffer } from 'node:stream/consumers';
import { Inject, Injectable } from '@nestjs/common';
import { flags } from '@kp/config';
import {
  planOf,
  type confirmParseSchema,
  type ParseResult,
  type ParsingStatus,
  type Visit,
} from '@kp/shared';
import { type z } from 'zod';
import { AuditService } from '../../core/audit/audit.service.js';
import { PlanService } from '../../core/authz/plan.service.js';
import { FamilyCryptoService } from '../../core/crypto/family-crypto.service.js';
import { ApiError } from '../../core/http/errors.js';
import { type MembershipContext } from '../../core/http/request.js';
import { PrismaService, type Tx } from '../../core/prisma/prisma.service.js';
import { maxParseBytes, withinParseLimits } from '../../core/providers/parser-limits.js';
import { PARSER, ParserError, type DocumentParser } from '../../core/providers/parser.js';
import { RateLimiter } from '../../core/rate-limit/rate-limiter.js';
import { readEncrypted } from '../../core/storage/read-encrypted.js';
import { STORAGE, type Storage } from '../../core/storage/storage.js';
import { ConsentsService } from '../consents/consents.service.js';
import { currentMember } from '../families/write-checks.js';
import { VisitsService } from '../visits/visits.service.js';
import { toResult } from './draft.js';

const PER_MINUTE = 5;

interface ChildScope {
  familyId: string;
  childId: string;
}

/** "2026-12", UTC. */
const currentMonth = () => new Date().toISOString().slice(0, 7);

/** The visit of a confirmed reading has one id per document, so a second tap finds it. */
export function confirmedVisitId(documentId: string): string {
  const hex = createHash('sha256')
    .update(`kp|parse-confirm|v1|${documentId.toLowerCase()}`)
    .digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Nothing of a reading is stored or logged: the draft goes to the client, and what the parent
 * confirms comes back as an ordinary visit.
 */
@Injectable()
export class ParsingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: FamilyCryptoService,
    private readonly plans: PlanService,
    private readonly consents: ConsentsService,
    private readonly audit: AuditService,
    private readonly limiter: RateLimiter,
    private readonly visits: VisitsService,
    @Inject(STORAGE) private readonly storage: Storage,
    @Inject(PARSER) private readonly parser: DocumentParser,
  ) {}

  async status(familyId: string): Promise<ParsingStatus> {
    const { entitlement } = await this.plans.load(familyId);
    const usage = await this.prisma.parseUsage.findUnique({
      where: { familyId_month: { familyId, month: currentMonth() } },
    });
    return {
      available: await this.available(),
      usedThisMonth: usage?.count ?? 0,
      monthlyLimit: entitlement.limits[planOf(entitlement)].parsesPerMonth,
    };
  }

  async parse(
    scope: ChildScope,
    { userId }: { userId: string },
    membership: MembershipContext,
    documentId: string,
  ): Promise<ParseResult> {
    const { familyId } = scope;
    if (!(await this.available())) throw new ApiError('PROVIDER_UNAVAILABLE');
    await this.limiter.consume({
      action: 'document-parse',
      subject: userId,
      limit: PER_MINUTE,
      windowSeconds: 60,
    });
    // Refusals first: without the consent the file is not even decrypted for this purpose.
    const file = await this.prisma.$transaction((tx) =>
      this.allowed(tx, scope, userId, documentId),
    );
    const unsupported: ParseResult = { status: 'unsupported', draft: null };
    if (Number(file.plainSize) > maxParseBytes(file.mimeType)) return unsupported;
    const cipher = await this.crypto.forFamily(familyId);
    const input = {
      content: await buffer(await readEncrypted(this.storage, cipher, file)),
      mimeType: file.mimeType,
    };
    if (!withinParseLimits(input)) return unsupported;

    const month = await this.reserve(scope, userId, membership, documentId);
    let answer: unknown;
    try {
      answer = await this.parser.parse(input);
    } catch (error) {
      // Anything unexpected may have happened after the call was sent.
      if (error instanceof ParserError && !error.charged) await this.refund(familyId, month);
      throw new ApiError('PROVIDER_UNAVAILABLE');
    }
    // The consent, the role or the document may have gone while the provider was working.
    await this.prisma.$transaction((tx) => this.allowed(tx, scope, userId, documentId));
    return toResult(answer);
  }

  async confirm(
    scope: ChildScope,
    userId: string,
    documentId: string,
    input: z.output<typeof confirmParseSchema>,
  ): Promise<Visit> {
    const document = await this.prisma.document.findFirst({
      where: { id: documentId, ...scope },
      select: { id: true },
    });
    if (!document) throw new ApiError('NOT_FOUND');
    const others = (input.documentIds ?? []).filter((id) => id.toLowerCase() !== document.id);
    return this.visits.create(
      scope,
      userId,
      { ...input, documentIds: [document.id, ...others] },
      confirmedVisitId(document.id),
    );
  }

  private async available(): Promise<boolean> {
    return flags.documentParsing && (await this.parser.available());
  }

  /** The reader's role and consent as they are now, and the file to read. */
  private async allowed(tx: Tx, scope: ChildScope, userId: string, documentId: string) {
    const { familyId } = scope;
    await this.plans.lockFamily(tx, familyId);
    await currentMember(tx, familyId, userId, 'documents.parse');
    await this.consents.assertGranted(tx, familyId, userId, 'DOCUMENT_PARSING');
    const document = await tx.document.findFirst({
      where: { id: documentId, ...scope, file: { status: 'READY' } },
      select: { file: true, child: { select: { status: true } } },
    });
    if (document?.child.status === 'ARCHIVED') throw new ApiError('CHILD_READ_ONLY');
    if (document?.child.status !== 'ACTIVE') throw new ApiError('NOT_FOUND');
    return document.file;
  }

  /** Counts the reading before the call, under the family lock; returns the month charged. */
  private async reserve(
    scope: ChildScope,
    userId: string,
    { role }: MembershipContext,
    documentId: string,
  ): Promise<string> {
    const { familyId, childId } = scope;
    const month = currentMonth();
    await this.prisma.$transaction(async (tx) => {
      await this.allowed(tx, scope, userId, documentId);
      const where = { familyId_month: { familyId, month } };
      const usage = await tx.parseUsage.findUnique({ where });
      await this.plans.assert(
        familyId,
        {
          operation: 'create',
          plan: 'FAM',
          quota: { kind: 'parse', usedThisMonth: usage?.count ?? 0 },
        },
        tx,
      );
      await tx.parseUsage.upsert({
        where,
        create: { familyId, month, count: 1 },
        update: { count: { increment: 1 } },
      });
      await this.audit.record(
        {
          familyId,
          childId,
          actorUserId: userId,
          actorRole: role,
          action: 'DOCUMENT_PARSED',
          target: 'document',
          targetId: documentId,
        },
        tx,
      );
    });
    return month;
  }

  private async refund(familyId: string, month: string): Promise<void> {
    await this.prisma.parseUsage.updateMany({
      where: { familyId, month, count: { gt: 0 } },
      data: { count: { decrement: 1 } },
    });
  }
}
