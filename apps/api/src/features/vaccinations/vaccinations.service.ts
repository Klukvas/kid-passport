import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { calendars } from '@kp/config/calendars';
import {
  addToDate,
  childSchedule,
  currentCalendar,
  doseState,
  recommendedFor,
  todayIn,
  type bulkVaccineRecordsSchema,
  type Calendar,
  type CalendarCountry,
  type CalendarVariant,
  type createVaccineRecordSchema,
  type putVaccinationCalendarSchema,
  type ScheduleItem,
  type updateVaccineRecordSchema,
  type Vaccinations,
  type VaccineRecord,
} from '@kp/shared';
import { type z } from 'zod';
import { PlanService } from '../../core/authz/plan.service.js';
import { FamilyCryptoService, type FamilyCipher } from '../../core/crypto/family-crypto.service.js';
import { ApiError } from '../../core/http/errors.js';
import { PrismaService, type Tx } from '../../core/prisma/prisma.service.js';
import { type Child, type VaccineRecord as Row } from '../../generated/prisma/client.js';
import { ConsentsService } from '../consents/consents.service.js';
import { assertRoom, currentMember } from '../families/write-checks.js';

export interface ChildScope {
  familyId: string;
  childId: string;
}

const field = (column: string, rowId: string) => ({ table: 'vaccine_records', column, rowId });
const asDate = (value: string | null | undefined) =>
  value === undefined ? undefined : value === null ? null : new Date(`${value}T00:00:00Z`);
const isoDate = (value: Date | null) => value?.toISOString().slice(0, 10) ?? null;
const invalid = (path: string, code: 'invalid' | 'invalid_date' | 'date_in_future' = 'invalid') =>
  new ApiError('VALIDATION', { fields: [{ path, code }] });

function calendarInfo(calendar: Calendar, now: Date) {
  const { id, country, validFrom, validTo, variants, sources } = calendar;
  return {
    id,
    country,
    validFrom,
    validTo,
    variants,
    sources,
    current: currentCalendar(calendars, country, now)?.id === id,
  };
}

/** The calendar items of a stored child; empty until a country is chosen. */
export function scheduleOf(child: Child): ScheduleItem[] {
  if (!child.calendarCountry) return [];
  return childSchedule(calendars, {
    birthDate: isoDate(child.birthDate)!,
    country: child.calendarCountry,
    variant: child.calendarVariant as CalendarVariant | null,
    version: child.calendarVersion,
    sex: child.sex,
  });
}

@Injectable()
export class VaccinationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: FamilyCryptoService,
    private readonly plans: PlanService,
    private readonly consents: ConsentsService,
  ) {}

  calendars(now = new Date()) {
    return calendars.map((calendar) => calendarInfo(calendar, now));
  }

  async read(
    { familyId, childId }: ChildScope,
    userId: string,
    now = new Date(),
  ): Promise<Vaccinations> {
    const child = await this.prisma.child.findFirst({ where: { id: childId, familyId } });
    if (!child) throw new ApiError('NOT_FOUND');
    const rows = await this.prisma.vaccineRecord.findMany({
      where: { familyId, childId },
      orderBy: [{ doneOn: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    const cipher = await this.crypto.forFamily(familyId);
    const records = rows.map((row) => view(row, cipher));
    const today = await this.today(userId, now);
    const items = scheduleOf(child);
    const byKey = new Map(records.flatMap((r) => (r.doseKey ? [[r.doseKey, r] as const] : [])));
    const shown = new Set(items.map((item) => item.key));
    return {
      calendar: chosen(child, now),
      items: items.map((item) => {
        const record = byKey.get(item.key) ?? null;
        return {
          doseKey: item.key,
          kind: item.kind,
          disease: item.disease,
          dose: item.dose,
          booster: item.booster,
          from: item.from,
          to: item.until && addToDate(item.until, { days: -1 }),
          state: doseState(item, today, record !== null),
          sexUnspecified: item.sexUnspecified,
          note: item.note,
          needsConfirmation: item.needsConfirmation,
          calendarId: item.calendarId,
          record,
        };
      }),
      otherRecords: records.filter((r) => !r.doseKey || !shown.has(r.doseKey)),
      recommended: child.calendarCountry
        ? recommendedFor(calendars, child.calendarCountry, now)
        : [],
    };
  }

  async setCalendar(
    { familyId, childId }: ChildScope,
    userId: string,
    { country, variant, version }: z.output<typeof putVaccinationCalendarSchema>,
  ): Promise<void> {
    if (version) {
      const found = calendars.some(
        (c) => c.id === version && c.country === country && c.variants.includes(variant ?? 'base'),
      );
      if (!found) throw invalid('version');
    }
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, familyId, userId);
      const { count } = await tx.child.updateMany({
        where: { id: childId, familyId },
        data: {
          calendarCountry: country,
          calendarVariant: variant ?? null,
          calendarVersion: version ?? null,
        },
      });
      if (count === 0) throw new ApiError('NOT_FOUND');
    });
  }

  async create(
    scope: ChildScope,
    userId: string,
    input: z.output<typeof createVaccineRecordSchema>,
  ): Promise<VaccineRecord> {
    const cipher = await this.crypto.forFamily(scope.familyId);
    const id = randomUUID();
    const row = await this.prisma.$transaction(async (tx) => {
      const child = await this.lockForWrite(tx, scope, userId);
      await this.checkRoom(tx, scope, 1);
      await this.checkInput(tx, scope, userId, child, input);
      let kind: Row['kind'] = 'VACCINATION';
      const doseKey = input.doseKey ?? null;
      if (doseKey !== null) {
        const item = scheduleOf(child).find((candidate) => candidate.key === doseKey);
        if (!item) throw invalid('doseKey');
        kind = item.kind;
        if (await tx.vaccineRecord.count({ where: { childId: scope.childId, doseKey } })) {
          throw new ApiError('CONFLICT');
        }
      }
      return tx.vaccineRecord.create({
        data: {
          id,
          ...scope,
          kind,
          doseKey,
          customNameEnc: cipher.encryptOptional(
            field('customNameEnc', id),
            input.customName ?? null,
          ),
          doneOn: asDate(input.doneOn) ?? null,
          noteEnc: cipher.encryptOptional(field('noteEnc', id), input.note ?? null),
          documentId: input.documentId ?? null,
          consentUserId: userId,
        },
      });
    });
    return view(row, cipher);
  }

  /** `consentUserId` stays with the creator (plan 2.6). */
  async update(
    scope: ChildScope,
    userId: string,
    id: string,
    input: z.output<typeof updateVaccineRecordSchema>,
  ): Promise<VaccineRecord> {
    const cipher = await this.crypto.forFamily(scope.familyId);
    const row = await this.prisma.$transaction(async (tx) => {
      const child = await this.lockForWrite(tx, scope, userId);
      const existing = await tx.vaccineRecord.findFirst({ where: { id, ...scope } });
      if (!existing) throw new ApiError('NOT_FOUND');
      if (input.customName !== undefined && existing.doseKey !== null) throw invalid('customName');
      await this.checkInput(tx, scope, userId, child, input);
      return tx.vaccineRecord.update({
        where: { id: existing.id },
        data: {
          ...(input.customName !== undefined && {
            customNameEnc: cipher.encrypt(field('customNameEnc', existing.id), input.customName),
          }),
          ...(input.note !== undefined && {
            noteEnc: cipher.encryptOptional(field('noteEnc', existing.id), input.note),
          }),
          doneOn: asDate(input.doneOn),
          documentId: input.documentId,
        },
      });
    });
    return view(row, cipher);
  }

  /** Marks already there are left as they are, so a repeated request changes nothing. */
  async bulk(
    scope: ChildScope,
    userId: string,
    { doseKeys, doneOn }: z.output<typeof bulkVaccineRecordsSchema>,
  ): Promise<VaccineRecord[]> {
    const cipher = await this.crypto.forFamily(scope.familyId);
    const rows = await this.prisma.$transaction(async (tx) => {
      const child = await this.lockForWrite(tx, scope, userId);
      await this.checkInput(tx, scope, userId, child, { doneOn });
      const items = new Map(scheduleOf(child).map((item) => [item.key, item]));
      const today = await this.today(userId, new Date(), tx);
      // Marking the whole list in one tap must not silence reminders that are years away.
      const open = (key: string) => {
        const item = items.get(key);
        return item !== undefined && !(item.from && item.from > today);
      };
      if (!doseKeys.every(open)) throw invalid('doseKeys');
      const marked = await tx.vaccineRecord.findMany({
        where: { childId: scope.childId, doseKey: { in: doseKeys } },
        select: { doseKey: true },
      });
      const skip = new Set(marked.map((row) => row.doseKey));
      const fresh = doseKeys.filter((key) => !skip.has(key));
      await this.checkRoom(tx, scope, fresh.length);
      return tx.vaccineRecord.createManyAndReturn({
        data: fresh.map((doseKey) => ({
          id: randomUUID(),
          ...scope,
          kind: items.get(doseKey)!.kind,
          doseKey,
          doneOn: asDate(doneOn) ?? null,
          consentUserId: userId,
        })),
      });
    });
    return rows.map((row) => view(row, cipher));
  }

  async remove({ familyId, childId }: ChildScope, userId: string, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, familyId, userId);
      const { count } = await tx.vaccineRecord.deleteMany({ where: { id, familyId, childId } });
      if (count === 0) throw new ApiError('NOT_FOUND');
    });
  }

  private async lock(tx: Tx, familyId: string, userId: string): Promise<void> {
    await this.plans.lockFamily(tx, familyId);
    await currentMember(tx, familyId, userId, 'vaccinations.write');
  }

  private async lockForWrite(tx: Tx, { familyId, childId }: ChildScope, userId: string) {
    await this.lock(tx, familyId, userId);
    await this.consents.assertGranted(tx, familyId, userId, 'HEALTH_DATA');
    const child = await tx.child.findFirst({ where: { id: childId, familyId } });
    if (!child) throw new ApiError('NOT_FOUND');
    return child;
  }

  private async checkRoom(tx: Tx, scope: ChildScope, added: number): Promise<void> {
    const count = await tx.vaccineRecord.count({ where: { ...scope } });
    if (added > 0) assertRoom('vaccineRecords', count + added - 1);
  }

  private async checkInput(
    tx: Tx,
    { familyId, childId }: ChildScope,
    userId: string,
    child: Child,
    { doneOn, documentId }: { doneOn?: string | null; documentId?: string | null },
  ): Promise<void> {
    if (doneOn) {
      if (doneOn < isoDate(child.birthDate)!) throw invalid('doneOn', 'invalid_date');
      if (doneOn > (await this.today(userId, new Date(), tx))) {
        throw invalid('doneOn', 'date_in_future');
      }
    }
    // The guard cannot see ids in a body: the document must be this child's.
    if (documentId) {
      const found = await tx.document.count({ where: { id: documentId, familyId, childId } });
      if (!found) throw invalid('documentId');
    }
  }

  private async today(userId: string, now: Date, db: Tx | PrismaService = this.prisma) {
    const { timezone } = await db.user.findUniqueOrThrow({
      where: { id: userId },
      select: { timezone: true },
    });
    return todayIn(timezone, now);
  }
}

function chosen(child: Child, now: Date): Vaccinations['calendar'] {
  const country: CalendarCountry | null = child.calendarCountry;
  if (!country) return null;
  const current = currentCalendar(calendars, country, now)!;
  const variant =
    country === 'PL' ? ((child.calendarVariant as CalendarVariant | null) ?? 'base') : 'base';
  const pinned = calendars.find(
    (c) => c.id === child.calendarVersion && c.country === country && c.variants.includes(variant),
  );
  return {
    country,
    variant,
    variantChosen: country !== 'PL' || child.calendarVariant !== null,
    variantRetired: !current.variants.includes(variant),
    pinnedVersion: pinned?.id ?? null,
    current: calendarInfo(current, now),
  };
}

function view(row: Row, cipher: FamilyCipher): VaccineRecord {
  return {
    id: row.id,
    kind: row.kind,
    doseKey: row.doseKey,
    customName: cipher.decryptOptional(field('customNameEnc', row.id), row.customNameEnc),
    doneOn: isoDate(row.doneOn),
    note: cipher.decryptOptional(field('noteEnc', row.id), row.noteEnc),
    documentId: row.documentId,
  };
}
