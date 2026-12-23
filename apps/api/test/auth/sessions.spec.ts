import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startApp, type TestApp } from '../helpers/app.js';
import { bearer, refresh, signIn } from '../helpers/auth.js';

const DAY = 86_400_000;

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const clock = () => vi.useFakeTimers({ toFake: ['Date'], now: new Date() });
const forward = (ms: number) => vi.setSystemTime(Date.now() + ms);
const me = (token: string) => request(t.server).get('/v1/me').set(bearer(token));
const code = async (call: request.Test) => (await call.expect(401)).body.error.code;
const pair = async (token: string) =>
  (await refresh(t, token).expect(200)).body as { accessToken: string; refreshToken: string };

describe('refresh rotation', () => {
  it('issues a new pair and retires the old access token', async () => {
    const first = await signIn(t);
    const second = await pair(first.refreshToken);
    expect(second.refreshToken).not.toBe(first.refreshToken);
    await me(second.accessToken).expect(200);
    // Not SESSION_REVOKED: the client refreshes and keeps its cache.
    expect(await code(me(first.accessToken))).toBe('UNAUTHENTICATED');
  });

  it('expires the access token after 15 minutes', async () => {
    clock();
    const first = await signIn(t);
    forward(15 * 60_000);
    expect(await code(me(first.accessToken))).toBe('ACCESS_TOKEN_EXPIRED');
    await me((await pair(first.refreshToken)).accessToken).expect(200);
  });

  it('repairs a lost response, however late the retry', async () => {
    clock();
    const first = await signIn(t);
    await pair(first.refreshToken);
    forward(61_000);
    const retried = await pair(first.refreshToken);
    await me(retried.accessToken).expect(200);
    await pair(retried.refreshToken);
  });

  it('revokes the session when a superseded token is presented', async () => {
    const first = await signIn(t);
    const lost = await pair(first.refreshToken);
    const current = await pair(first.refreshToken);
    expect(await code(refresh(t, lost.refreshToken))).toBe('SESSION_REVOKED');
    expect(await code(me(current.accessToken))).toBe('SESSION_REVOKED');
    expect(await code(refresh(t, current.refreshToken))).toBe('SESSION_REVOKED');
  });

  it('revokes on reuse after the successor access token was used', async () => {
    const first = await signIn(t);
    const second = await pair(first.refreshToken);
    await me(second.accessToken).expect(200);
    expect(await code(refresh(t, first.refreshToken))).toBe('SESSION_REVOKED');
    expect(await code(me(second.accessToken))).toBe('SESSION_REVOKED');
  });

  it('revokes on reuse after the successor itself was used', async () => {
    const first = await signIn(t);
    const second = await pair(first.refreshToken);
    await pair(second.refreshToken);
    expect(await code(refresh(t, first.refreshToken))).toBe('SESSION_REVOKED');
  });

  it('serialises parallel refreshes and keeps one live successor', async () => {
    const first = await signIn(t);
    const responses = await Promise.all(
      Array.from({ length: 4 }, () => refresh(t, first.refreshToken)),
    );
    expect(responses.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    const live = await t.prisma.refreshToken.count({
      where: {
        session: { userId: first.user.id, revokedAt: null },
        parentId: { not: null },
        supersededAt: null,
      },
    });
    expect(live).toBe(1);
  });

  // The access check reads the session, the refresh commits, then the access check writes.
  it('does not let a racing access request confirm the new successor', async () => {
    const first = await signIn(t);
    const real = t.prisma.session.findUnique.bind(t.prisma.session);
    let rotated = false;
    const spy = vi.spyOn(t.prisma.session, 'findUnique').mockImplementationOnce((async (
      args: Parameters<typeof real>[0],
    ) => {
      const session = await real(args);
      // The response of this refresh is lost.
      await refresh(t, first.refreshToken).expect(200);
      rotated = true;
      return session;
    }) as never);
    await me(first.accessToken);
    expect(spy).toHaveBeenCalled();
    expect(rotated).toBe(true);
    await refresh(t, first.refreshToken).expect(200);
  });

  it('expires a refresh token after 60 days', async () => {
    clock();
    const first = await signIn(t);
    forward(59 * DAY);
    const second = await pair(first.refreshToken);
    forward(60 * DAY);
    expect(await code(refresh(t, second.refreshToken))).toBe('SESSION_REVOKED');
  });

  it('calls an unknown refresh token a revoked session', async () => {
    expect(await code(refresh(t, 'x'.repeat(43)))).toBe('SESSION_REVOKED');
  });
});

describe('ending sessions', () => {
  it('logs out: access and refresh answer SESSION_REVOKED', async () => {
    const first = await signIn(t);
    await request(t.server).post('/v1/auth/logout').set(bearer(first.accessToken)).expect(200);
    expect(await code(me(first.accessToken))).toBe('SESSION_REVOKED');
    expect(await code(refresh(t, first.refreshToken))).toBe('SESSION_REVOKED');
  });

  it('lists devices and ends one of them or all others', async () => {
    const phone = await signIn(t);
    const tablet = await signIn(t, phone.email);
    const old = await signIn(t, phone.email);
    const list = async () =>
      (await request(t.server).get('/v1/me/sessions').set(bearer(phone.accessToken)).expect(200))
        .body.sessions as { id: string; current: boolean }[];
    expect(await list()).toHaveLength(3);

    await request(t.server).delete('/v1/me/sessions').set(bearer(phone.accessToken)).expect(200);
    expect(await list()).toEqual([expect.objectContaining({ current: true })]);
    for (const other of [tablet, old]) {
      expect(await code(me(other.accessToken))).toBe('SESSION_REVOKED');
      expect(await code(refresh(t, other.refreshToken))).toBe('SESSION_REVOKED');
    }
  });
});
