import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../helpers/app.js';
import { newEmail, requestCode, verify } from '../helpers/auth.js';

const ORIGIN = 'https://web.test';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());

async function webSignIn() {
  const email = newEmail();
  const { challengeId, code } = await requestCode(t, email);
  const response = await verify(t, { challengeId, email, code, client: 'web' })
    .set('Origin', ORIGIN)
    .expect(200);
  const [setCookie] = response.headers['set-cookie'] as unknown as string[];
  return { response, setCookie: setCookie!, cookie: setCookie!.split(';')[0]! };
}

describe('web sessions', () => {
  it('lives in a protected cookie for 14 days, without tokens in the body', async () => {
    const { response, setCookie } = await webSignIn();
    expect(Object.keys(response.body).sort()).toEqual(['csrfToken', 'user']);
    expect(setCookie).toMatch(/^__Host-kp_session=[A-Za-z0-9_-]{43};/);
    for (const flag of ['Path=/', 'HttpOnly', 'Secure', 'SameSite=Lax']) {
      expect(setCookie).toContain(flag);
    }
    expect(setCookie).not.toContain('Domain=');
    const expires = new Date(/Expires=([^;]+)/.exec(setCookie)![1]!);
    expect((expires.getTime() - Date.now()) / 86_400_000).toBeCloseTo(14, 1);
  });

  it('refuses sign-in from a missing or foreign origin without using up the code', async () => {
    const email = newEmail();
    const { challengeId, code } = await requestCode(t, email);
    const body = { challengeId, email, code, client: 'web' };
    await verify(t, body).expect(403);
    await verify(t, body).set('Origin', 'https://evil.test').expect(403);
    await verify(t, body).set('Origin', ORIGIN).expect(200);
  });

  it('needs the CSRF token and the origin to change anything, and clears the cookie', async () => {
    const { response, cookie } = await webSignIn();
    const { csrfToken } = response.body as { csrfToken: string };
    const again = await request(t.server).get('/v1/auth/csrf').set('Cookie', cookie).expect(200);
    expect(again.body).toEqual({ csrfToken });

    const logout = (headers: Record<string, string>) =>
      request(t.server)
        .post('/v1/auth/logout')
        .set({ Cookie: cookie, ...headers });
    await logout({ Origin: ORIGIN }).expect(403);
    await logout({ 'X-CSRF-Token': csrfToken }).expect(403);
    await logout({ Origin: 'https://evil.test', 'X-CSRF-Token': csrfToken }).expect(403);
    const done = await logout({ Origin: ORIGIN, 'X-CSRF-Token': csrfToken }).expect(200);
    expect(String(done.headers['set-cookie'])).toContain('__Host-kp_session=;');
    const after = await request(t.server).get('/v1/me').set('Cookie', cookie).expect(401);
    expect(after.body.error.code).toBe('SESSION_REVOKED');
  });
});
