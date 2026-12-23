import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  ageOn,
  createFamilySchemaFor,
  todayIn,
  type ChildDetail,
  type Family,
  type PlainDateString,
  type updateFamilySchema,
} from '@kp/shared';
import { type z } from 'zod';
import { FamilyCryptoService, type FamilyCipher } from '../../core/crypto/family-crypto.service.js';
import { ApiError } from '../../core/http/errors.js';
import { toFieldErrors } from '../../core/http/field-errors.js';
import { PrismaService, type Tx } from '../../core/prisma/prisma.service.js';
import {
  type Child,
  type Family as FamilyRow,
  type Membership,
} from '../../generated/prisma/client.js';
import { ReviewAccount } from '../auth/review-account.js';

/** A repeat of the same request within this time is a double submission. */
const DOUBLE_SUBMIT_MS = 10 * 60_000;

type CreateFamily = z.output<ReturnType<typeof createFamilySchemaFor>>;
type Created = { family: Family; child: ChildDetail };
type Viewer = Pick<Membership, 'role' | 'isOwner'>;

const familyName = (id: string) => ({ table: 'families', column: 'nameEnc', rowId: id });
const displayName = (id: string) => ({ table: 'memberships', column: 'displayNameEnc', rowId: id });
const childField = (column: string, rowId: string) => ({ table: 'children', column, rowId });

@Injectable()
export class FamiliesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: FamilyCryptoService,
    private readonly review: ReviewAccount,
  ) {}

  /** The family, its owner, its data key and the first child, all or nothing. */
  async create(userId: string, body: unknown): Promise<Created> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (this.review.isReviewEmail(user.email)) throw new ApiError('FORBIDDEN');
    const now = new Date();
    const today = todayIn(user.timezone, now);
    const parsed = createFamilySchemaFor(today).safeParse(body);
    if (!parsed.success) {
      throw new ApiError('VALIDATION', { fields: toFieldErrors(parsed.error, body) });
    }
    const input = parsed.data;
    return this.prisma.$transaction(async (tx) => {
      // Two submissions of one user run one after the other.
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
      return (
        (await this.findDuplicate(tx, userId, input, today)) ??
        (await this.insert(tx, userId, input, today))
      );
    });
  }

  async read(familyId: string, viewer: Viewer): Promise<Family> {
    const family = await this.prisma.family.findUniqueOrThrow({ where: { id: familyId } });
    return this.view(family, viewer, await this.crypto.forFamily(familyId));
  }

  async update(
    familyId: string,
    membership: Viewer & { id: string },
    input: z.output<typeof updateFamilySchema>,
  ): Promise<Family> {
    const cipher = await this.crypto.forFamily(familyId);
    const family = await this.prisma.$transaction(async (tx) => {
      if (input.displayName !== undefined) {
        await tx.membership.update({
          where: { id: membership.id },
          data: {
            displayNameEnc: cipher.encryptOptional(displayName(membership.id), input.displayName),
          },
        });
      }
      return tx.family.update({
        where: { id: familyId },
        data:
          input.name === undefined
            ? {}
            : { nameEnc: cipher.encryptOptional(familyName(familyId), input.name) },
      });
    });
    return this.view(family, membership, cipher);
  }

  private view(family: FamilyRow, viewer: Viewer, cipher: FamilyCipher): Family {
    return {
      id: family.id,
      name: cipher.decryptOptional(familyName(family.id), family.nameEnc),
      status: family.status,
      role: viewer.role,
      isOwner: viewer.isOwner,
      createdAt: family.createdAt.toISOString(),
    };
  }

  private async findDuplicate(
    tx: Tx,
    userId: string,
    input: CreateFamily,
    today: PlainDateString,
  ): Promise<Created | null> {
    const recent = await tx.membership.findMany({
      where: {
        userId,
        isOwner: true,
        status: 'ACTIVE',
        family: { status: 'ACTIVE', createdAt: { gt: new Date(Date.now() - DOUBLE_SUBMIT_MS) } },
      },
      include: { family: { include: { children: true } } },
    });
    for (const { role, isOwner, family } of recent) {
      const cipher = await this.crypto.forFamily(family.id, tx);
      for (const child of family.children) {
        const detail = childDetail(child, cipher, today);
        const same =
          detail.firstName === input.child.firstName &&
          detail.lastName === (input.child.lastName ?? null) &&
          detail.birthDate === input.child.birthDate;
        if (same) return { family: this.view(family, { role, isOwner }, cipher), child: detail };
      }
    }
    return null;
  }

  private async insert(
    tx: Tx,
    userId: string,
    input: CreateFamily,
    today: PlainDateString,
  ): Promise<Created> {
    const familyId = randomUUID();
    await tx.family.create({ data: { id: familyId, billingRef: randomUUID() } });
    // Exactly one key per family id; a retried transaction starts with a new id.
    const cipher = await this.crypto.createKey(familyId, tx);
    const family = await tx.family.update({
      where: { id: familyId },
      data: { nameEnc: cipher.encryptOptional(familyName(familyId), input.name) },
    });
    const membershipId = randomUUID();
    await tx.membership.create({
      data: {
        id: membershipId,
        familyId,
        userId,
        role: 'PARENT',
        isOwner: true,
        displayNameEnc: cipher.encryptOptional(displayName(membershipId), input.displayName),
      },
    });
    const childId = randomUUID();
    const { firstName, lastName, birthDate, sex, calendarCountry, calendarVariant } = input.child;
    const child = await tx.child.create({
      data: {
        id: childId,
        familyId,
        firstNameEnc: cipher.encrypt(childField('firstNameEnc', childId), firstName),
        lastNameEnc: cipher.encryptOptional(childField('lastNameEnc', childId), lastName),
        birthDate: new Date(`${birthDate}T00:00:00Z`),
        sex,
        calendarCountry,
        calendarVariant,
      },
    });
    return {
      family: this.view(family, { role: 'PARENT', isOwner: true }, cipher),
      child: childDetail(child, cipher, today),
    };
  }
}

/** A child of a new family: active and writable, without health data. */
function childDetail(child: Child, cipher: FamilyCipher, today: PlainDateString): ChildDetail {
  const birthDate = child.birthDate.toISOString().slice(0, 10);
  const field = (column: string) => childField(column, child.id);
  return {
    id: child.id,
    firstName: cipher.decrypt(field('firstNameEnc'), child.firstNameEnc),
    lastName: cipher.decryptOptional(field('lastNameEnc'), child.lastNameEnc),
    hasPhoto: child.photoFileId !== null,
    age: ageOn(birthDate, today),
    status: child.status,
    writable: child.status === 'ACTIVE',
    birthDate,
    sex: child.sex,
    calendarCountry: child.calendarCountry,
    calendarVariant: child.calendarVariant as ChildDetail['calendarVariant'],
    bloodGroup: cipher.decryptOptional(
      field('bloodGroupEnc'),
      child.bloodGroupEnc,
    ) as ChildDetail['bloodGroup'],
    notes: cipher.decryptOptional(field('notesEnc'), child.notesEnc),
  };
}
