import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  ageOn,
  childCalendarSchema,
  createChildSchemaFor,
  isChildWritable,
  todayIn,
  updateChildSchemaFor,
  type ChildDetail,
  type ChildSummary,
  type PlainDateString,
} from '@kp/shared';
import { type z } from 'zod';
import { AuditService } from '../../core/audit/audit.service.js';
import { PlanService, type PlanState } from '../../core/authz/plan.service.js';
import { FamilyCryptoService, type FamilyCipher } from '../../core/crypto/family-crypto.service.js';
import { ApiError } from '../../core/http/errors.js';
import { toFieldErrors } from '../../core/http/field-errors.js';
import { type MembershipContext } from '../../core/http/request.js';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import { type Child } from '../../generated/prisma/client.js';
import { ConsentsService } from '../consents/consents.service.js';
import { currentMember } from '../families/write-checks.js';

const field = (column: string, rowId: string) => ({ table: 'children', column, rowId });
const asDate = (value: PlainDateString) => new Date(`${value}T00:00:00Z`);
const isoDate = (value: Date) => value.toISOString().slice(0, 10);

/** Children that are waiting for deletion are not listed; restoring them is a separate screen. */
const LISTED = ['ACTIVE', 'ARCHIVED'] as const;

interface View {
  cipher: FamilyCipher;
  plan: PlanState;
  today: PlainDateString;
}

@Injectable()
export class ChildrenService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: FamilyCryptoService,
    private readonly plans: PlanService,
    private readonly consents: ConsentsService,
    private readonly audit: AuditService,
  ) {}

  async list(membership: MembershipContext, userId: string) {
    const rows = await this.prisma.child.findMany({
      where: { familyId: membership.familyId, status: { in: [...LISTED] } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const view = await this.view(membership.familyId, userId);
    const children = rows.map((row) => this.shape(row, membership, view));
    for (const row of rows) await this.logHealthView(row, membership, userId);
    return children;
  }

  async read(membership: MembershipContext, userId: string, childId: string) {
    const row = await this.prisma.child.findFirst({
      where: { id: childId, familyId: membership.familyId, status: { in: [...LISTED] } },
    });
    if (!row) throw new ApiError('NOT_FOUND');
    const child = this.shape(row, membership, await this.view(membership.familyId, userId));
    await this.logHealthView(row, membership, userId);
    return child;
  }

  async create(membership: MembershipContext, userId: string, body: unknown) {
    const { familyId } = membership;
    const today = await this.today(userId);
    const input = parse(createChildSchemaFor(today), body);
    const cipher = await this.crypto.forFamily(familyId);
    const id = randomUUID();
    await this.prisma.$transaction(async (tx) => {
      await this.plans.lockFamily(tx, familyId);
      await currentMember(tx, familyId, userId, 'child.write');
      const activeCount = await tx.child.count({ where: { familyId, status: 'ACTIVE' } });
      await this.plans.assert(
        familyId,
        { operation: 'create', plan: 'ANY', quota: { kind: 'children', activeCount } },
        tx,
      );
      await tx.child.create({
        data: {
          id,
          familyId,
          firstNameEnc: cipher.encrypt(field('firstNameEnc', id), input.firstName),
          lastNameEnc: cipher.encryptOptional(field('lastNameEnc', id), input.lastName),
          birthDate: asDate(input.birthDate),
          sex: input.sex,
          calendarCountry: input.calendarCountry,
          calendarVariant: input.calendarVariant,
        },
      });
    });
    return this.read(membership, userId, id);
  }

  async update(membership: MembershipContext, userId: string, childId: string, body: unknown) {
    const { familyId } = membership;
    const input = parse(updateChildSchemaFor(await this.today(userId)), body);
    const cipher = await this.crypto.forFamily(familyId);
    await this.prisma.$transaction(async (tx) => {
      await this.plans.lockFamily(tx, familyId);
      await currentMember(tx, familyId, userId, 'child.write');
      const row = await tx.child.findFirst({ where: { id: childId, familyId } });
      if (!row) throw new ApiError('NOT_FOUND');
      parse(childCalendarSchema, {
        calendarCountry:
          input.calendarCountry === undefined ? row.calendarCountry : input.calendarCountry,
        calendarVariant:
          input.calendarVariant === undefined ? row.calendarVariant : input.calendarVariant,
      });
      const { firstName, lastName, birthDate, sex, calendarCountry, calendarVariant } = input;
      if (birthDate !== undefined && asDate(birthDate).getTime() !== row.birthDate.getTime()) {
        // What was announced was for other dates: the right ones must be announced again.
        await tx.reminderDeliveryDose.deleteMany({ where: { childId: row.id, familyId } });
      }
      await tx.child.update({
        where: { id: row.id },
        data: {
          ...(firstName !== undefined && {
            firstNameEnc: cipher.encrypt(field('firstNameEnc', row.id), firstName),
          }),
          ...(lastName !== undefined && {
            lastNameEnc: cipher.encryptOptional(field('lastNameEnc', row.id), lastName),
          }),
          ...(birthDate !== undefined && { birthDate: asDate(birthDate) }),
          sex,
          calendarCountry,
          calendarVariant,
        },
      });
    });
    return this.read(membership, userId, childId);
  }

  /**
   * Blood group and notes belong to their last setter (plan 2.6). Clearing a value writes no
   * health data, so it needs no consent.
   */
  async setHealthField(
    { familyId }: MembershipContext,
    userId: string,
    childId: string,
    column: 'bloodGroupEnc' | 'notesEnc',
    value: string | null,
  ): Promise<void> {
    const cipher = await this.crypto.forFamily(familyId);
    const [owner, setAt] =
      column === 'bloodGroupEnc'
        ? (['bloodConsentUserId', 'bloodGroupSetAt'] as const)
        : (['notesConsentUserId', 'notesSetAt'] as const);
    await this.prisma.$transaction(async (tx) => {
      await this.plans.lockFamily(tx, familyId);
      await currentMember(tx, familyId, userId, 'health.write');
      if (value !== null) {
        await this.consents.assertGranted(tx, familyId, userId, 'HEALTH_DATA');
      }
      const child = await tx.child.findFirst({ where: { id: childId, familyId } });
      if (!child) throw new ApiError('NOT_FOUND');
      await tx.child.update({
        where: { id: child.id },
        data: {
          [column]: cipher.encryptOptional(field(column, child.id), value),
          [owner]: value === null ? null : userId,
          [setAt]: value === null ? null : new Date(),
        },
      });
    });
  }

  private async view(familyId: string, userId: string): Promise<View> {
    return {
      cipher: await this.crypto.forFamily(familyId),
      plan: await this.plans.load(familyId),
      today: await this.today(userId),
    };
  }

  private async today(userId: string): Promise<PlainDateString> {
    const { timezone } = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { timezone: true },
    });
    return todayIn(timezone, new Date());
  }

  /** Only what the role may see is decrypted. */
  private shape(row: Child, { role }: MembershipContext, { cipher, plan, today }: View) {
    const birthDate = isoDate(row.birthDate);
    const summary: ChildSummary = {
      id: row.id,
      firstName: cipher.decrypt(field('firstNameEnc', row.id), row.firstNameEnc),
      hasPhoto: row.photoFileId !== null,
      age: ageOn(birthDate, today),
      status: row.status,
      writable: isChildWritable(plan.entitlement, plan.family, row.id),
    };
    if (role !== 'PARENT') return summary;
    const read = (column: 'lastNameEnc' | 'bloodGroupEnc' | 'notesEnc') =>
      cipher.decryptOptional(field(column, row.id), row[column]);
    const detail: ChildDetail = {
      ...summary,
      lastName: read('lastNameEnc'),
      birthDate,
      sex: row.sex,
      calendarCountry: row.calendarCountry,
      calendarVariant: row.calendarVariant as ChildDetail['calendarVariant'],
      bloodGroup: read('bloodGroupEnc') as ChildDetail['bloodGroup'],
      notes: read('notesEnc'),
    };
    return detail;
  }

  /** A response with health data is a view of a medical section (plan 2.7). */
  private async logHealthView(row: Child, { familyId, role }: MembershipContext, userId: string) {
    if (role !== 'PARENT' || (!row.bloodGroupEnc && !row.notesEnc)) return;
    await this.audit.recordView({
      familyId,
      childId: row.id,
      actorUserId: userId,
      actorRole: role,
      target: 'profile',
    });
  }
}

function parse<T extends z.ZodType>(schema: T, body: unknown): z.output<T> {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new ApiError('VALIDATION', { fields: toFieldErrors(parsed.error, body) });
  }
  return parsed.data;
}
