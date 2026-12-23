import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  type createContactSchema,
  type EmergencyContact,
  type updateContactSchema,
} from '@kp/shared';
import { type z } from 'zod';
import { FamilyCryptoService, type FamilyCipher } from '../../core/crypto/family-crypto.service.js';
import { ApiError } from '../../core/http/errors.js';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import { type EmergencyContact as ContactRow, type Prisma } from '../../generated/prisma/client.js';

const field = (column: string, rowId: string) => ({ table: 'emergency_contacts', column, rowId });

/** Contacts of a child that waits for deletion are hidden together with the child. */
const visible = (): Prisma.EmergencyContactWhereInput => ({
  OR: [{ childId: null }, { child: { status: { in: ['ACTIVE', 'ARCHIVED'] } } }],
});

@Injectable()
export class ContactsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: FamilyCryptoService,
  ) {}

  async list(familyId: string): Promise<EmergencyContact[]> {
    const rows = await this.prisma.emergencyContact.findMany({
      where: { familyId, ...visible() },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    const cipher = await this.crypto.forFamily(familyId);
    return rows.map((row) => view(row, cipher));
  }

  async create(
    familyId: string,
    input: z.output<typeof createContactSchema>,
  ): Promise<EmergencyContact> {
    if (input.childId) await this.checkChild(familyId, input.childId);
    const cipher = await this.crypto.forFamily(familyId);
    const id = randomUUID();
    const row = await this.prisma.emergencyContact.create({
      data: {
        id,
        familyId,
        childId: input.childId,
        relationKey: input.relationKey,
        position: input.position,
        nameEnc: cipher.encrypt(field('nameEnc', id), input.name),
        phoneEnc: cipher.encrypt(field('phoneEnc', id), input.phone),
      },
    });
    return view(row, cipher);
  }

  async update(
    familyId: string,
    id: string,
    input: z.output<typeof updateContactSchema>,
  ): Promise<EmergencyContact> {
    const existing = await this.find(familyId, id);
    // Both the child it belongs to and the one it moves to must accept writes.
    for (const childId of [existing.childId, input.childId]) {
      if (childId) await this.checkChild(familyId, childId);
    }
    const cipher = await this.crypto.forFamily(familyId);
    const sealed = (column: string, value: string | undefined) =>
      value === undefined ? undefined : cipher.encrypt(field(column, existing.id), value);
    const row = await this.prisma.emergencyContact.update({
      where: { id: existing.id },
      data: {
        childId: input.childId,
        relationKey: input.relationKey,
        position: input.position,
        nameEnc: sealed('nameEnc', input.name),
        phoneEnc: sealed('phoneEnc', input.phone),
      },
    });
    return view(row, cipher);
  }

  async remove(familyId: string, id: string): Promise<void> {
    const { id: rowId } = await this.find(familyId, id);
    await this.prisma.emergencyContact.delete({ where: { id: rowId } });
  }

  private async find(familyId: string, id: string): Promise<ContactRow> {
    const row = await this.prisma.emergencyContact.findFirst({
      where: { id, familyId, ...visible() },
    });
    if (!row) throw new ApiError('NOT_FOUND');
    return row;
  }

  /** The guard cannot see a child id in a body. */
  private async checkChild(familyId: string, childId: string): Promise<void> {
    const child = await this.prisma.child.findFirst({
      where: { id: childId, familyId },
      select: { status: true },
    });
    if (child?.status === 'ARCHIVED') throw new ApiError('CHILD_READ_ONLY');
    if (child?.status !== 'ACTIVE') {
      throw new ApiError('VALIDATION', { fields: [{ path: 'childId', code: 'invalid' }] });
    }
  }
}

function view(row: ContactRow, cipher: FamilyCipher): EmergencyContact {
  return {
    id: row.id,
    childId: row.childId,
    name: cipher.decrypt(field('nameEnc', row.id), row.nameEnc),
    relationKey: row.relationKey as EmergencyContact['relationKey'],
    phone: cipher.decrypt(field('phoneEnc', row.id), row.phoneEnc),
    position: row.position,
  };
}
