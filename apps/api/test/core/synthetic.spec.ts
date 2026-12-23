import { buffer } from 'node:stream/consumers';
import {
  createChildSchemaFor,
  createContactSchema,
  createDoctorSchema,
  putBloodGroupSchema,
  todayIn,
} from '@kp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FamilyCryptoService } from '../../src/core/crypto/family-crypto.service.js';
import { readEncrypted } from '../../src/core/storage/read-encrypted.js';
import { STORAGE, type Storage } from '../../src/core/storage/storage.js';
import { seedSynthetic } from '../../src/scripts/synthetic-data.js';
import { startApp, type TestApp } from '../helpers/app.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());

const deps = () => ({
  env: t.env,
  prisma: t.prisma,
  crypto: t.app.get(FamilyCryptoService),
  storage: t.app.get<Storage>(STORAGE),
});

describe('synthetic data', () => {
  it('is refused in production', async () => {
    const env = { ...t.env, NODE_ENV: 'production' as const };
    await expect(seedSynthetic({ ...deps(), env })).rejects.toThrow(/production/);
    expect(await t.prisma.user.count()).toBe(0);
  });

  it('produces records that the API itself would accept', async () => {
    await seedSynthetic(deps());
    const iso = (value: Date) => value.toISOString().slice(0, 10);
    const reader = async (familyId: string, table: string, rowId: string) => {
      const cipher = await deps().crypto.forFamily(familyId);
      return (column: string, data: Uint8Array | null) =>
        cipher.decryptOptional({ table, column, rowId }, data);
    };

    for (const child of await t.prisma.child.findMany({ include: { vaccineRecords: true } })) {
      const read = await reader(child.familyId, 'children', child.id);
      const schema = createChildSchemaFor(todayIn('Europe/Warsaw', new Date()));
      schema.parse({
        firstName: read('firstNameEnc', child.firstNameEnc),
        lastName: read('lastNameEnc', child.lastNameEnc),
        birthDate: iso(child.birthDate),
        sex: child.sex,
        calendarCountry: child.calendarCountry,
        calendarVariant: child.calendarVariant,
      });
      putBloodGroupSchema.parse({ bloodGroup: read('bloodGroupEnc', child.bloodGroupEnc) });
      for (const { doneOn } of child.vaccineRecords) {
        if (doneOn) expect(doneOn >= child.birthDate && doneOn <= new Date()).toBe(true);
      }
    }
    for (const doctor of await t.prisma.doctor.findMany()) {
      const read = await reader(doctor.familyId, 'doctors', doctor.id);
      createDoctorSchema.parse({
        name: read('nameEnc', doctor.nameEnc),
        specialty: read('specialtyEnc', doctor.specialtyEnc),
        clinic: read('clinicEnc', doctor.clinicEnc),
        phone: read('phoneEnc', doctor.phoneEnc),
        address: read('addressEnc', doctor.addressEnc),
      });
    }
    for (const contact of await t.prisma.emergencyContact.findMany()) {
      const read = await reader(contact.familyId, 'emergency_contacts', contact.id);
      createContactSchema.parse({
        name: read('nameEnc', contact.nameEnc),
        phone: read('phoneEnc', contact.phoneEnc),
        relationKey: contact.relationKey,
        position: contact.position,
      });
    }
  });

  it('creates the families once, readable with the family keys', async () => {
    expect(await seedSynthetic(deps())).toEqual({ families: 0 });
    expect(await t.prisma.family.count()).toBe(3);
    const roles = await t.prisma.membership.groupBy({ by: ['role'], _count: true });
    expect(roles.map((r) => r.role).sort()).toEqual(['NANNY', 'PARENT', 'RELATIVE']);
    expect(await t.prisma.membership.count({ where: { expiresAt: { lt: new Date() } } })).toBe(1);

    const names = await Promise.all(
      (await t.prisma.child.findMany()).map(async (child) => {
        const cipher = await deps().crypto.forFamily(child.familyId);
        const ref = { table: 'children', column: 'firstNameEnc', rowId: child.id };
        return cipher.decrypt(ref, child.firstNameEnc);
      }),
    );
    expect(Math.max(...names.map((n) => n.length))).toBeGreaterThanOrEqual(25);

    const file = await t.prisma.storedFile.findFirstOrThrow();
    const cipher = await deps().crypto.forFamily(file.familyId);
    const plain = await buffer(await readEncrypted(deps().storage, cipher, file));
    expect(plain.toString()).toContain('%PDF');
  });
});
