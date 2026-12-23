import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  visitMomentsSchema,
  type createVisitSchema,
  type updateVisitSchema,
  type Visit,
} from '@kp/shared';
import { type z } from 'zod';
import { PlanService } from '../../core/authz/plan.service.js';
import { FamilyCryptoService, type FamilyCipher } from '../../core/crypto/family-crypto.service.js';
import { ApiError } from '../../core/http/errors.js';
import { toFieldErrors } from '../../core/http/field-errors.js';
import { PrismaService, type Tx } from '../../core/prisma/prisma.service.js';
import { type Visit as VisitRow } from '../../generated/prisma/client.js';
import { ConsentsService } from '../consents/consents.service.js';
import { assertRoom, currentMember } from '../families/write-checks.js';

interface ChildScope {
  familyId: string;
  childId: string;
}
type VisitInput = z.output<typeof updateVisitSchema>;
type StoredVisit = VisitRow & { documents: { documentId: string }[] };

const field = (column: string, rowId: string) => ({ table: 'visits', column, rowId });
const include = {
  documents: { select: { documentId: true }, orderBy: { documentId: 'asc' } },
} as const;

const asDate = (value: string | null | undefined) =>
  value === undefined ? undefined : value === null ? null : new Date(`${value}T00:00:00Z`);
const isoDate = (value: Date | null) => value?.toISOString().slice(0, 10) ?? null;

@Injectable()
export class VisitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: FamilyCryptoService,
    private readonly plans: PlanService,
    private readonly consents: ConsentsService,
  ) {}

  async list({ familyId, childId }: ChildScope): Promise<Visit[]> {
    const rows = await this.prisma.visit.findMany({
      where: { familyId, childId },
      include,
      orderBy: [{ visitOn: 'desc' }, { visitTime: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }],
    });
    const cipher = await this.crypto.forFamily(familyId);
    return rows.map((row) => view(row, cipher));
  }

  async read({ familyId, childId }: ChildScope, id: string): Promise<Visit> {
    const row = await this.prisma.visit.findFirst({ where: { id, familyId, childId }, include });
    if (!row) throw new ApiError('NOT_FOUND');
    return view(row, await this.crypto.forFamily(familyId));
  }

  /**
   * With an `id` chosen by the caller, a repeated call returns the visit of the first one instead
   * of creating another: the family lock orders the two. If that visit says something else, the
   * caller is told instead of believing that the new values were saved.
   */
  async create(
    scope: ChildScope,
    userId: string,
    input: z.output<typeof createVisitSchema>,
    id: string = randomUUID(),
  ): Promise<Visit> {
    const cipher = await this.crypto.forFamily(scope.familyId);
    const row = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, scope.familyId, userId);
      await this.consents.assertGranted(tx, scope.familyId, userId, 'HEALTH_DATA');
      const existing = await tx.visit.findFirst({ where: { id, ...scope }, include });
      if (existing) {
        if (!says(view(existing, cipher), input)) {
          throw new ApiError('CONFLICT', { fields: [{ path: 'visit', code: 'already_exists' }] });
        }
        return existing;
      }
      assertRoom('visits', await tx.visit.count({ where: { ...scope } }));
      await this.checkReferences(tx, scope, input, null);
      return tx.visit.create({
        data: {
          ...columns(input, id, cipher),
          id,
          ...scope,
          visitOn: asDate(input.visitOn)!,
          consentUserId: userId,
          documents: { create: documentRows(input.documentIds) },
        },
        include,
      });
    });
    return view(row, cipher);
  }

  /** `consentUserId` stays with the creator (plan 2.6). */
  async update(scope: ChildScope, userId: string, id: string, input: VisitInput): Promise<Visit> {
    const cipher = await this.crypto.forFamily(scope.familyId);
    const row = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, scope.familyId, userId);
      await this.consents.assertGranted(tx, scope.familyId, userId, 'HEALTH_DATA');
      const existing = await tx.visit.findFirst({ where: { id, ...scope } });
      if (!existing) throw new ApiError('NOT_FOUND');
      checkMoments({
        visitOn: input.visitOn ?? isoDate(existing.visitOn),
        visitTime: input.visitTime === undefined ? existing.visitTime : input.visitTime,
        nextVisitOn:
          input.nextVisitOn === undefined ? isoDate(existing.nextVisitOn) : input.nextVisitOn,
        nextVisitTime:
          input.nextVisitTime === undefined ? existing.nextVisitTime : input.nextVisitTime,
      });
      await this.checkReferences(tx, scope, input, existing.doctorId);
      return tx.visit.update({
        where: { id: existing.id },
        data: {
          ...columns(input, existing.id, cipher),
          visitOn: asDate(input.visitOn) ?? undefined,
          ...(input.documentIds && {
            documents: { deleteMany: {}, create: documentRows(input.documentIds) },
          }),
        },
        include,
      });
    });
    return view(row, cipher);
  }

  async remove({ familyId, childId }: ChildScope, userId: string, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, familyId, userId);
      const { count } = await tx.visit.deleteMany({ where: { id, familyId, childId } });
      if (count === 0) throw new ApiError('NOT_FOUND');
    });
  }

  private async lock(tx: Tx, familyId: string, userId: string): Promise<void> {
    await this.plans.lockFamily(tx, familyId);
    await currentMember(tx, familyId, userId, 'visits.write');
  }

  /** The guard cannot see ids in a body: the doctor and documents must belong here. */
  private async checkReferences(
    tx: Tx,
    { familyId, childId }: ChildScope,
    { doctorId, documentIds }: VisitInput,
    currentDoctorId: string | null,
  ): Promise<void> {
    const invalid = (path: string) =>
      new ApiError('VALIDATION', { fields: [{ path, code: 'invalid' }] });
    if (doctorId && doctorId.toLowerCase() !== currentDoctorId) {
      // A removed doctor cannot be picked again.
      const found = await tx.doctor.count({ where: { id: doctorId, familyId, archivedAt: null } });
      if (!found) throw invalid('doctorId');
    }
    if (documentIds?.length) {
      const found = await tx.document.count({
        where: { id: { in: documentIds }, familyId, childId },
      });
      if (found !== new Set(documentIds.map((id) => id.toLowerCase())).size) {
        throw invalid('documentIds');
      }
    }
  }
}

function checkMoments(visit: object): void {
  const parsed = visitMomentsSchema.safeParse(visit);
  if (!parsed.success) {
    throw new ApiError('VALIDATION', { fields: toFieldErrors(parsed.error, visit) });
  }
}

const documentRows = (ids: string[] = []) => ids.map((documentId) => ({ documentId }));

/** The optional columns that were sent. */
function columns(input: VisitInput, rowId: string, cipher: FamilyCipher) {
  const sealed = (column: string, value: string | null | undefined) =>
    value === undefined ? undefined : cipher.encryptOptional(field(column, rowId), value);
  return {
    doctorId: input.doctorId,
    visitTime: input.visitTime,
    reasonEnc: sealed('reasonEnc', input.reason),
    prescriptionsEnc: sealed('prescriptionsEnc', input.prescriptions),
    nextVisitOn: asDate(input.nextVisitOn),
    nextVisitTime: input.nextVisitTime,
  };
}

const COMPARED = [
  'visitOn',
  'visitTime',
  'doctorId',
  'reason',
  'prescriptions',
  'nextVisitOn',
  'nextVisitTime',
] as const;

function says(visit: Visit, input: z.output<typeof createVisitSchema>): boolean {
  const { documentIds } = visit;
  const wanted = (input.documentIds ?? []).map((id) => id.toLowerCase()).sort();
  return (
    documentIds.length === wanted.length &&
    documentIds.every((id, i) => id === wanted[i]) &&
    COMPARED.every((key) => visit[key] === (input[key] ?? null))
  );
}

function view(row: StoredVisit, cipher: FamilyCipher): Visit {
  return {
    id: row.id,
    visitOn: isoDate(row.visitOn)!,
    visitTime: row.visitTime,
    doctorId: row.doctorId,
    reason: cipher.decryptOptional(field('reasonEnc', row.id), row.reasonEnc),
    prescriptions: cipher.decryptOptional(field('prescriptionsEnc', row.id), row.prescriptionsEnc),
    nextVisitOn: isoDate(row.nextVisitOn),
    nextVisitTime: row.nextVisitTime,
    documentIds: row.documents.map((d) => d.documentId),
  };
}
