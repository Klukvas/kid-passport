import { randomInt, randomUUID } from 'node:crypto';
import { INVITE_CODE_ALPHABET } from '@kp/shared';
import { hashToken, newToken } from '../../src/core/auth/tokens.js';
import { AppHmac } from '../../src/core/crypto/app-hmac.js';
import { type Role } from '../../src/generated/prisma/client.js';
import { type TestApp } from '../helpers/app.js';
import { later } from '../helpers/factories.js';

/** A row as the service writes it, for tests that need the secrets without its limits. */
export async function createInvite(
  t: TestApp,
  data: {
    familyId: string;
    createdById: string;
    role: Role;
    expiresAt?: Date;
    accessExpiresAt?: Date;
  },
) {
  const id = randomUUID();
  const token = newToken(16);
  const code = Array.from({ length: 8 }, () => INVITE_CODE_ALPHABET[randomInt(32)]).join('');
  await t.prisma.invite.create({
    data: {
      id,
      tokenHash: hashToken(token),
      codeHash: t.app.get(AppHmac).mac('invite-code', code),
      ...(data.role === 'NANNY' && { accessExpiresAt: later(48 * 3_600_000) }),
      ...data,
      expiresAt: data.expiresAt ?? later(),
    },
  });
  return { id, token, code };
}
