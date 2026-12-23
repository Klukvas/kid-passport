import { randomUUID } from 'node:crypto';
import { hashToken, newToken } from '../../src/core/auth/tokens.js';
import { type PrismaService } from '../../src/core/prisma/prisma.service.js';
import { type ChildStatus, type Role } from '../../src/generated/prisma/client.js';

const HOUR = 3_600_000;
export const later = (ms = HOUR) => new Date(Date.now() + ms);

export async function createUser(prisma: PrismaService): Promise<string> {
  const id = randomUUID();
  await prisma.user.create({ data: { id, email: `${id}@test.example` } });
  return id;
}

export async function createSession(
  prisma: PrismaService,
  userId: string,
  data: { kind?: 'MOBILE' | 'WEB'; accessExpiresAt?: Date; revokedAt?: Date } = {},
) {
  const id = randomUUID();
  const token = newToken();
  await prisma.session.create({
    data: {
      id,
      userId,
      kind: 'MOBILE',
      accessHash: hashToken(token),
      accessExpiresAt: later(),
      expiresAt: later(24 * HOUR),
      ...data,
    },
  });
  return { id, token };
}

export async function createFamily(prisma: PrismaService, paid = false): Promise<string> {
  const id = randomUUID();
  await prisma.family.create({ data: { id, billingRef: randomUUID() } });
  if (paid) {
    await prisma.familyEntitlement.create({
      data: { familyId: id, planKey: 'family', accessUntil: later() },
    });
  }
  return id;
}

export async function addMember(
  prisma: PrismaService,
  familyId: string,
  userId: string,
  role: Role,
  data: { isOwner?: boolean; expiresAt?: Date } = {},
): Promise<string> {
  const id = randomUUID();
  const expiresAt = role === 'NANNY' ? later() : undefined;
  await prisma.membership.create({ data: { id, familyId, userId, role, expiresAt, ...data } });
  return id;
}

export async function createChild(
  prisma: PrismaService,
  familyId: string,
  data: { status?: ChildStatus; createdAt?: Date } = {},
): Promise<string> {
  const id = randomUUID();
  await prisma.child.create({
    data: {
      id,
      familyId,
      firstNameEnc: new Uint8Array([1]),
      birthDate: new Date('2020-01-01'),
      ...data,
    },
  });
  return id;
}
