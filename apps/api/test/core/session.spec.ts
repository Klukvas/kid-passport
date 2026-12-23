import { randomUUID } from 'node:crypto';
import { type Request } from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { SessionAuth } from '../../src/core/auth/session-auth.service.js';
import { hashToken, newToken } from '../../src/core/auth/tokens.js';
import { startApp, type TestApp } from '../helpers/app.js';
import { createSession, createUser } from '../helpers/factories.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());

const bearer = (token: string) =>
  ({ headers: { authorization: `Bearer ${token}` } }) as unknown as Request;
const successor = async (sessionId: string) => {
  const id = randomUUID();
  await t.prisma.refreshToken.create({ data: { id, sessionId, tokenHash: hashToken(newToken()) } });
  return id;
};
const confirmedAt = async (id: string) =>
  (await t.prisma.refreshToken.findUniqueOrThrow({ where: { id } })).confirmedAt;

describe('refresh confirmation by the access token', () => {
  it('does not confirm a successor issued while the old access token was being checked', async () => {
    const session = await createSession(t.prisma, await createUser(t.prisma));
    const first = await successor(session.id);
    let second = '';
    const find = t.prisma.session.findUnique.bind(t.prisma.session);
    const spy = vi.spyOn(t.prisma.session, 'findUnique').mockImplementationOnce((async (
      args: Parameters<typeof find>[0],
    ) => {
      const read = await find(args);
      // A rotation commits between the read and the confirmation; its answer is lost.
      await t.prisma.refreshToken.update({
        where: { id: first },
        data: { supersededAt: new Date() },
      });
      second = await successor(session.id);
      await t.prisma.session.update({
        where: { id: session.id },
        data: { accessHash: hashToken(newToken()) },
      });
      return read;
    }) as never);
    await t.app.get(SessionAuth).authenticate(bearer(session.token));
    spy.mockRestore();
    expect(await confirmedAt(second)).toBeNull();
    expect(await confirmedAt(first)).toBeNull();
  });

  it('confirms the successor that was issued with the token', async () => {
    const session = await createSession(t.prisma, await createUser(t.prisma));
    const id = await successor(session.id);
    await t.app.get(SessionAuth).authenticate(bearer(session.token));
    expect(await confirmedAt(id)).not.toBeNull();
  });
});
