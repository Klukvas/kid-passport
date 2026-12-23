import { type EmergencyContact, type BloodGroup } from '@kp/shared';
import { type FamilyCipher } from '../../core/crypto/family-crypto.service.js';
import { type Db } from '../../core/prisma/prisma.service.js';

/** What the card in the app and the public page read. Each loader decrypts only what it returns. */

interface ChildScope {
  familyId: string;
  childId: string;
}

const ORDER = [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }] as const;

export async function loadAllergies(db: Db, cipher: FamilyCipher, scope: ChildScope) {
  const rows = await db.allergy.findMany({ where: { ...scope }, orderBy: [...ORDER] });
  return {
    updated: rows.map((row) => row.updatedAt),
    items: rows.map((row) => {
      const ref = (column: string) => ({ table: 'allergies', column, rowId: row.id });
      return {
        allergen: cipher.decrypt(ref('allergenEnc'), row.allergenEnc),
        reaction: cipher.decryptOptional(ref('reactionEnc'), row.reactionEnc),
        action: cipher.decryptOptional(ref('actionEnc'), row.actionEnc),
      };
    }),
  };
}

export async function loadMedications(db: Db, cipher: FamilyCipher, scope: ChildScope) {
  const rows = await db.medication.findMany({ where: { ...scope }, orderBy: [...ORDER] });
  return {
    updated: rows.map((row) => row.updatedAt),
    items: rows.map((row) => {
      const ref = (column: string) => ({ table: 'medications', column, rowId: row.id });
      return {
        name: cipher.decrypt(ref('nameEnc'), row.nameEnc),
        dosage: cipher.decryptOptional(ref('dosageEnc'), row.dosageEnc),
      };
    }),
  };
}

/** The contacts of the family and those of this child. */
export async function loadContacts(
  db: Db,
  cipher: FamilyCipher,
  { familyId, childId }: ChildScope,
) {
  const rows = await db.emergencyContact.findMany({
    where: { familyId, OR: [{ childId: null }, { childId }] },
    orderBy: [...ORDER],
  });
  return {
    updated: rows.map((row) => row.updatedAt),
    items: rows.map((row) => {
      const ref = (column: string) => ({ table: 'emergency_contacts', column, rowId: row.id });
      return {
        name: cipher.decrypt(ref('nameEnc'), row.nameEnc),
        relationKey: row.relationKey as EmergencyContact['relationKey'],
        phone: cipher.decrypt(ref('phoneEnc'), row.phoneEnc),
      };
    }),
  };
}

export function bloodGroupOf(
  cipher: FamilyCipher,
  child: { id: string; bloodGroupEnc: Uint8Array | null },
): BloodGroup | null {
  const ref = { table: 'children', column: 'bloodGroupEnc', rowId: child.id };
  return cipher.decryptOptional(ref, child.bloodGroupEnc) as BloodGroup | null;
}

export function firstNameOf(
  cipher: FamilyCipher,
  child: { id: string; firstNameEnc: Uint8Array },
): string {
  const ref = { table: 'children', column: 'firstNameEnc', rowId: child.id };
  return cipher.decrypt(ref, child.firstNameEnc);
}
