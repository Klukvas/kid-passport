// Talks to the real API beside the browser: the fake mailbox and a second device of the same user.
import { randomUUID } from 'node:crypto';
import { request } from 'node:http';
import { expect } from '@playwright/test';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- a plain module without types.
// @ts-ignore
import { PORTS } from '../ports.mjs';

export const uniqueEmail = () => `e2e-${randomUUID()}@example.com`;

interface Options {
  method?: string;
  body?: unknown;
  token?: string;
}

/**
 * The second device calls from another loopback address, because one address may ask for one code
 * a minute per e-mail. Linux routes all of 127/8; macOS needs `ifconfig lo0 alias 127.0.0.2`.
 */
function call(path: string, { method = 'GET', body, token }: Options = {}) {
  return new Promise<{ status: number; data: unknown }>((resolve, reject) => {
    const outgoing = request(
      {
        host: '127.0.0.1',
        port: PORTS.api,
        localAddress: '127.0.0.2',
        path: `/v1${path}`,
        method,
        headers: {
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
      },
      (response) => {
        let text = '';
        response.on('data', (chunk) => (text += chunk));
        response.on('end', () =>
          resolve({ status: response.statusCode ?? 0, data: text ? JSON.parse(text) : null }),
        );
      },
    );
    outgoing.on('error', reject);
    outgoing.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

/** The code of the newest letter to this address; letters leave after the API has answered. */
export async function mailedCode(email: string, after = 0): Promise<string> {
  let code = '';
  await expect
    .poll(async () => {
      const { data } = await call(`/test/mailbox?to=${encodeURIComponent(email)}`);
      const { messages } = data as { messages: { code?: string }[] };
      code = messages.length > after ? (messages.at(-1)?.code ?? '') : '';
      return code;
    })
    .toMatch(/^\d{6}$/);
  return code;
}

export const otherCode = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

export async function secondDevice(email: string) {
  const asked = await call('/auth/code', { method: 'POST', body: { email, locale: 'uk' } });
  expect(asked.status).toBe(202);
  const { challengeId } = asked.data as { challengeId: string };
  const code = await mailedCode(email);
  const verified = await call('/auth/verify', {
    method: 'POST',
    body: { challengeId, email, code, client: 'mobile' },
  });
  expect(verified.status).toBe(200);
  const { accessToken: token } = verified.data as { accessToken: string };

  return {
    async createFamily(): Promise<void> {
      const child = { firstName: 'Марко', birthDate: '2022-05-04' };
      const created = await call('/families', { method: 'POST', token, body: { child } });
      expect(created.status).toBeLessThan(300);
    },
    async sessionCount(): Promise<number> {
      const listed = await call('/me/sessions', { token });
      return (listed.data as { sessions: unknown[] }).sessions.length;
    },
    async signOutOthers(): Promise<void> {
      expect((await call('/me/sessions', { method: 'DELETE', token })).status).toBe(200);
    },
  };
}
