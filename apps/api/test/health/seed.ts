import { randomBytes, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { hashToken, newToken } from '../../src/core/auth/tokens.js';
import { FamilyCryptoService } from '../../src/core/crypto/family-crypto.service.js';
import { cipherSizeOf } from '../../src/core/crypto/file-stream.js';
import { STORAGE, type Storage } from '../../src/core/storage/storage.js';
import { type TestApp } from '../helpers/app.js';

export const JPEG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  Buffer.from('synthetic jpeg body '.repeat(10)),
]);

export const cipherOf = (t: TestApp, familyId: string) =>
  t.app.get(FamilyCryptoService).forFamily(familyId);

export const storageOf = (t: TestApp) => t.app.get<Storage>(STORAGE);

export async function grantHealth(t: TestApp, familyId: string, userId: string): Promise<void> {
  await t.prisma.consent.create({
    data: {
      id: randomUUID(),
      familyId,
      userId,
      kind: 'HEALTH_DATA',
      textVersion: 'draft-1',
      locale: 'uk',
    },
  });
}

interface Scope {
  familyId: string;
  childId: string;
}

async function sealer(t: TestApp, familyId: string, table: string, rowId: string) {
  const cipher = await cipherOf(t, familyId);
  return (column: string, value: string) => cipher.encrypt({ table, column, rowId }, value);
}

export async function seedAllergy(t: TestApp, scope: Scope, by: string, allergen = 'Peanut') {
  const id = randomUUID();
  const seal = await sealer(t, scope.familyId, 'allergies', id);
  await t.prisma.allergy.create({
    data: {
      id,
      familyId: scope.familyId,
      childId: scope.childId,
      consentUserId: by,
      allergenEnc: seal('allergenEnc', allergen),
    },
  });
  return id;
}

export async function seedMedication(t: TestApp, scope: Scope, by: string, name = 'Medicine') {
  const id = randomUUID();
  const seal = await sealer(t, scope.familyId, 'medications', id);
  await t.prisma.medication.create({
    data: {
      id,
      familyId: scope.familyId,
      childId: scope.childId,
      consentUserId: by,
      nameEnc: seal('nameEnc', name),
    },
  });
  return id;
}

export async function seedCondition(t: TestApp, scope: Scope, by: string) {
  const id = randomUUID();
  const seal = await sealer(t, scope.familyId, 'health_conditions', id);
  await t.prisma.healthCondition.create({
    data: {
      id,
      familyId: scope.familyId,
      childId: scope.childId,
      consentUserId: by,
      textEnc: seal('textEnc', 'Glasses'),
    },
  });
  return id;
}

export async function seedDoctor(t: TestApp, familyId: string) {
  const id = randomUUID();
  const seal = await sealer(t, familyId, 'doctors', id);
  await t.prisma.doctor.create({ data: { id, familyId, nameEnc: seal('nameEnc', 'Doctor') } });
  return id;
}

export async function seedVisit(t: TestApp, scope: Scope, by: string) {
  const id = randomUUID();
  await t.prisma.visit.create({
    data: {
      id,
      familyId: scope.familyId,
      childId: scope.childId,
      consentUserId: by,
      visitOn: new Date('2026-01-10'),
    },
  });
  return id;
}

export async function seedContact(
  t: TestApp,
  familyId: string,
  { childId, name = 'Mum', phone = '+380 00 000 00 00' } = {} as {
    childId?: string;
    name?: string;
    phone?: string;
  },
) {
  const id = randomUUID();
  const seal = await sealer(t, familyId, 'emergency_contacts', id);
  await t.prisma.emergencyContact.create({
    data: {
      id,
      familyId,
      childId,
      relationKey: 'mother',
      nameEnc: seal('nameEnc', name),
      phoneEnc: seal('phoneEnc', phone),
    },
  });
  return id;
}

export async function seedPhoto(t: TestApp, { familyId, childId }: Scope, content = JPEG) {
  const id = randomUUID();
  const salt = new Uint8Array(randomBytes(32));
  const storageKey = randomUUID();
  const cipher = await cipherOf(t, familyId);
  await storageOf(t).put(storageKey, cipher.encryptFile(id, salt, Readable.from([content])));
  await t.prisma.storedFile.create({
    data: {
      id,
      familyId,
      purpose: 'CHILD_PHOTO',
      status: 'READY',
      storageKey,
      mimeType: 'image/jpeg',
      plainSize: content.length,
      cipherSize: cipherSizeOf(content.length),
      salt,
    },
  });
  await t.prisma.child.update({ where: { id: childId }, data: { photoFileId: id } });
  await t.prisma.family.update({
    where: { id: familyId },
    data: { storageBytes: { increment: content.length } },
  });
  return { id, storageKey };
}

/** A working link, made directly: the API refuses one for a family that is being purged. */
export async function seedLink(t: TestApp, { familyId, childId }: Scope): Promise<string> {
  const id = randomUUID();
  const token = newToken(16);
  const seal = await sealer(t, familyId, 'emergency_links', id);
  await t.prisma.emergencyLink.create({
    data: {
      id,
      familyId,
      childId,
      tokenHash: hashToken(token),
      tokenEnc: seal('tokenEnc', token),
      expiresAt: new Date(Date.now() + 3_600_000),
    },
  });
  return token;
}

export function multipart(content: Buffer, name = 'photo') {
  const boundary = 'kp-test-boundary';
  const body = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"; filename="a.jpg"\r\n` +
        'Content-Type: image/jpeg\r\n\r\n',
    ),
    content,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return { type: `multipart/form-data; boundary=${boundary}`, body };
}
