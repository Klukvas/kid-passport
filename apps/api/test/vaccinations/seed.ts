import { randomUUID } from 'node:crypto';
import { type TestApp } from '../helpers/app.js';

export async function seedRecord(
  t: TestApp,
  scope: { familyId: string; childId: string },
  by: string,
  doseKey: string | null = 'UA-HEPB-1',
): Promise<string> {
  const id = randomUUID();
  await t.prisma.vaccineRecord.create({
    data: { id, ...scope, doseKey, consentUserId: by },
  });
  return id;
}
