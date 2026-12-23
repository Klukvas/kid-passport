import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PlanService } from '../../core/authz/plan.service.js';
import { FamilyCryptoService, type FamilyCipher } from '../../core/crypto/family-crypto.service.js';
import { type Bytes } from '../../core/crypto/field-crypto.js';
import { ApiError } from '../../core/http/errors.js';
import { PrismaService, type Db, type Tx } from '../../core/prisma/prisma.service.js';
import { ConsentsService } from '../consents/consents.service.js';
import { assertRoom, currentMember } from '../families/write-checks.js';

/** The three lists of a child that differ only in their encrypted text columns. */
export const HEALTH_KINDS = {
  allergies: {
    table: 'allergies',
    fields: ['allergen', 'reaction', 'action'],
    rows: (db: Db) => db.allergy as unknown as Rows,
  },
  medications: {
    table: 'medications',
    fields: ['name', 'dosage', 'note'],
    rows: (db: Db) => db.medication as unknown as Rows,
  },
  conditions: {
    table: 'health_conditions',
    fields: ['text'],
    rows: (db: Db) => db.healthCondition as unknown as Rows,
  },
} as const;
export type HealthKind = keyof typeof HEALTH_KINDS;

interface Row {
  id: string;
  position: number;
  updatedAt: Date;
  [column: string]: unknown;
}

/** The part of the Prisma delegates that the three models share. */
interface Rows {
  findMany(args: object): Promise<Row[]>;
  findFirst(args: object): Promise<Row | null>;
  create(args: { data: object }): Promise<Row>;
  update(args: { where: object; data: object }): Promise<Row>;
  updateMany(args: { where: object; data: object }): Promise<{ count: number }>;
  deleteMany(args: { where: object }): Promise<{ count: number }>;
  count(args: { where: object }): Promise<number>;
}

export type HealthInput = Record<string, string | number | null | undefined>;

export interface ChildScope {
  familyId: string;
  childId: string;
}

@Injectable()
export class HealthItemsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: FamilyCryptoService,
    private readonly plans: PlanService,
    private readonly consents: ConsentsService,
  ) {}

  async list(kind: HealthKind, { familyId, childId }: ChildScope) {
    const rows = await HEALTH_KINDS[kind].rows(this.prisma).findMany({
      where: { familyId, childId },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    const cipher = await this.crypto.forFamily(familyId);
    return rows.map((row) => view(kind, row, cipher));
  }

  async create(kind: HealthKind, scope: ChildScope, userId: string, input: HealthInput) {
    const cipher = await this.crypto.forFamily(scope.familyId);
    const id = randomUUID();
    const row = await this.write(kind, scope.familyId, userId, async (tx) => {
      const rows = HEALTH_KINDS[kind].rows(tx);
      assertRoom(kind, await rows.count({ where: { ...scope } }));
      return rows.create({
        data: {
          ...encrypted(kind, id, input, cipher),
          id,
          ...scope,
          position: input.position,
          consentUserId: userId,
        },
      });
    });
    return view(kind, row, cipher);
  }

  /** `consentUserId` stays with the creator (plan 2.6). */
  async update(
    kind: HealthKind,
    { familyId, childId }: ChildScope,
    userId: string,
    id: string,
    input: HealthInput,
  ) {
    const cipher = await this.crypto.forFamily(familyId);
    const row = await this.write(kind, familyId, userId, async (tx) => {
      const rows = HEALTH_KINDS[kind].rows(tx);
      const existing = await rows.findFirst({ where: { id, familyId, childId } });
      if (!existing) throw new ApiError('NOT_FOUND');
      return rows.update({
        where: { id: existing.id },
        data: { ...encrypted(kind, existing.id, input, cipher), position: input.position },
      });
    });
    return view(kind, row, cipher);
  }

  /** Removing needs no consent. */
  async remove(
    kind: HealthKind,
    { familyId, childId }: ChildScope,
    userId: string,
    id: string,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, kind, familyId, userId);
      const { count } = await HEALTH_KINDS[kind]
        .rows(tx)
        .deleteMany({ where: { id, familyId, childId } });
      if (count === 0) throw new ApiError('NOT_FOUND');
    });
  }

  private write<T>(
    kind: HealthKind,
    familyId: string,
    userId: string,
    run: (tx: Tx) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, kind, familyId, userId);
      await this.consents.assertGranted(tx, familyId, userId, 'HEALTH_DATA');
      return run(tx);
    });
  }

  private async lock(tx: Tx, kind: HealthKind, familyId: string, userId: string): Promise<void> {
    await this.plans.lockFamily(tx, familyId);
    const permission = kind === 'allergies' ? 'allergies.write' : 'health.write';
    await currentMember(tx, familyId, userId, permission);
  }
}

/** Columns for the fields that were sent; the required one of each kind cannot be null. */
function encrypted(kind: HealthKind, rowId: string, input: HealthInput, cipher: FamilyCipher) {
  const { table, fields } = HEALTH_KINDS[kind];
  const data: Record<string, Bytes | null> = {};
  for (const name of fields) {
    const value = input[name] as string | null | undefined;
    if (value === undefined) continue;
    const column = `${name}Enc`;
    data[column] = cipher.encryptOptional({ table, column, rowId }, value);
  }
  return data;
}

function view(kind: HealthKind, row: Row, cipher: FamilyCipher) {
  const { table, fields } = HEALTH_KINDS[kind];
  const text = fields.map((name) => {
    const column = `${name}Enc`;
    const data = row[column] as Uint8Array | null;
    return [name, cipher.decryptOptional({ table, column, rowId: row.id }, data)];
  });
  return {
    id: row.id,
    position: row.position,
    updatedAt: row.updatedAt.toISOString(),
    ...Object.fromEntries(text),
  };
}
