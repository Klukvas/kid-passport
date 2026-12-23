import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { type createDoctorSchema, type Doctor, type updateDoctorSchema } from '@kp/shared';
import { type z } from 'zod';
import { PlanService } from '../../core/authz/plan.service.js';
import { FamilyCryptoService, type FamilyCipher } from '../../core/crypto/family-crypto.service.js';
import { ApiError } from '../../core/http/errors.js';
import { PrismaService, type Tx } from '../../core/prisma/prisma.service.js';
import { type Doctor as DoctorRow } from '../../generated/prisma/client.js';
import { assertRoom, currentMember } from '../families/write-checks.js';

const field = (column: string, rowId: string) => ({ table: 'doctors', column, rowId });

@Injectable()
export class DoctorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: FamilyCryptoService,
    private readonly plans: PlanService,
  ) {}

  async list(familyId: string): Promise<Doctor[]> {
    const rows = await this.prisma.doctor.findMany({
      where: { familyId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const cipher = await this.crypto.forFamily(familyId);
    return rows.map((row) => view(row, cipher));
  }

  async create(
    familyId: string,
    userId: string,
    input: z.output<typeof createDoctorSchema>,
  ): Promise<Doctor> {
    const cipher = await this.crypto.forFamily(familyId);
    const id = randomUUID();
    const row = await this.write(familyId, userId, async (tx) => {
      assertRoom('doctors', await tx.doctor.count({ where: { familyId } }));
      return tx.doctor.create({
        data: {
          id,
          familyId,
          nameEnc: cipher.encrypt(field('nameEnc', id), input.name),
          specialtyEnc: cipher.encryptOptional(field('specialtyEnc', id), input.specialty),
          clinicEnc: cipher.encryptOptional(field('clinicEnc', id), input.clinic),
          phoneEnc: cipher.encryptOptional(field('phoneEnc', id), input.phone),
          addressEnc: cipher.encryptOptional(field('addressEnc', id), input.address),
        },
      });
    });
    return view(row, cipher);
  }

  async update(
    familyId: string,
    userId: string,
    id: string,
    { name, specialty, clinic, phone, address }: z.output<typeof updateDoctorSchema>,
  ): Promise<Doctor> {
    const cipher = await this.crypto.forFamily(familyId);
    const row = await this.write(familyId, userId, async (tx) => {
      const existing = await tx.doctor.findFirst({ where: { id, familyId } });
      if (!existing) throw new ApiError('NOT_FOUND');
      const optional = (column: string, value: string | null | undefined) =>
        value === undefined ? undefined : cipher.encryptOptional(field(column, existing.id), value);
      return tx.doctor.update({
        where: { id: existing.id },
        data: {
          nameEnc:
            name === undefined ? undefined : cipher.encrypt(field('nameEnc', existing.id), name),
          specialtyEnc: optional('specialtyEnc', specialty),
          clinicEnc: optional('clinicEnc', clinic),
          phoneEnc: optional('phoneEnc', phone),
          addressEnc: optional('addressEnc', address),
        },
      });
    });
    return view(row, cipher);
  }

  async remove(familyId: string, userId: string, id: string): Promise<void> {
    // A visit that picks this doctor takes the same family lock.
    await this.write(familyId, userId, async (tx) => {
      const doctor = await tx.doctor.findFirst({
        where: { id, familyId },
        select: { id: true, _count: { select: { visits: true } } },
      });
      if (!doctor) throw new ApiError('NOT_FOUND');
      if (doctor._count.visits === 0) await tx.doctor.delete({ where: { id: doctor.id } });
      else await tx.doctor.update({ where: { id: doctor.id }, data: { archivedAt: new Date() } });
    });
  }

  private write<T>(familyId: string, userId: string, run: (tx: Tx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await this.plans.lockFamily(tx, familyId);
      await currentMember(tx, familyId, userId, 'doctors.write');
      return run(tx);
    });
  }
}

function view(row: DoctorRow, cipher: FamilyCipher): Doctor {
  const read = (column: 'specialtyEnc' | 'clinicEnc' | 'phoneEnc' | 'addressEnc') =>
    cipher.decryptOptional(field(column, row.id), row[column]);
  return {
    id: row.id,
    name: cipher.decrypt(field('nameEnc', row.id), row.nameEnc),
    specialty: read('specialtyEnc'),
    clinic: read('clinicEnc'),
    phone: read('phoneEnc'),
    address: read('addressEnc'),
    archived: row.archivedAt !== null,
  };
}
