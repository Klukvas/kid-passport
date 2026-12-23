import { randomUUID } from 'node:crypto';
import { FamilyCryptoService } from '../../src/core/crypto/family-crypto.service.js';
import { type Role } from '../../src/generated/prisma/client.js';
import { type TestApp } from './app.js';
import { addMember, createSession, createUser } from './factories.js';

/** Unlike the plain factories: with a data key and a child whose name can be decrypted. */
export async function createKeyedFamily(t: TestApp) {
  const familyId = randomUUID();
  await t.prisma.family.create({ data: { id: familyId, billingRef: randomUUID() } });
  const cipher = await t.app.get(FamilyCryptoService).createKey(familyId);
  const childId = randomUUID();
  const firstNameEnc = cipher.encrypt(
    { table: 'children', column: 'firstNameEnc', rowId: childId },
    'Test child',
  );
  await t.prisma.child.create({
    data: { id: childId, familyId, firstNameEnc, birthDate: new Date('2020-01-01') },
  });
  return { familyId, childId, cipher };
}

export interface Person {
  userId: string;
  email: string;
  token: string;
  sessionId: string;
  membershipId?: string;
}

export async function createPerson(
  t: TestApp,
  membership?: {
    familyId: string;
    role: Role;
    isOwner?: boolean;
    expiresAt?: Date;
  },
): Promise<Person> {
  const userId = await createUser(t.prisma);
  let membershipId: string | undefined;
  if (membership) {
    const { familyId, role, ...data } = membership;
    membershipId = await addMember(t.prisma, familyId, userId, role, data);
  }
  const session = await createSession(t.prisma, userId);
  const email = `${userId}@test.example`;
  return { userId, email, token: session.token, sessionId: session.id, membershipId };
}
