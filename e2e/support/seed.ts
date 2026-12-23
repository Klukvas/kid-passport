// A parent with a child who already has data, written through the real API from a second address,
// so that the browser can then sign in and find it there.
import { request } from 'node:http';
import { expect } from '@playwright/test';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- a plain module without types.
// @ts-ignore
import { PORTS } from '../ports.mjs';
import { mailedCode, uniqueEmail } from './api';

function send(path: string, method: string, token: string, body?: unknown) {
  return new Promise<{ status: number; data: Record<string, unknown>; bytes: Buffer }>(
    (resolve, reject) => {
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
          const chunks: Buffer[] = [];
          response.on('data', (chunk: Buffer) => chunks.push(chunk));
          response.on('end', () => {
            const bytes = Buffer.concat(chunks);
            const json = response.headers['content-type']?.includes('json');
            resolve({
              status: response.statusCode ?? 0,
              data: json ? JSON.parse(bytes.toString()) : {},
              bytes,
            });
          });
        },
      );
      outgoing.on('error', reject);
      outgoing.end(body === undefined ? undefined : JSON.stringify(body));
    },
  );
}

export async function seedFamily(firstName: string) {
  const email = uniqueEmail();
  const asked = await send('/auth/code', 'POST', '', { email, locale: 'uk' });
  const code = await mailedCode(email);
  const verified = await send('/auth/verify', 'POST', '', {
    challengeId: asked.data.challengeId,
    email,
    code,
    client: 'mobile',
  });
  const token = verified.data.accessToken as string;
  const call = async (method: string, path: string, body?: unknown) => {
    const answer = await send(path, method, token, body);
    expect(answer.status, `${method} ${path}`).toBeLessThan(300);
    return answer;
  };

  const child = { firstName, birthDate: '2020-04-12' };
  const created = (await call('POST', '/families', { child })).data as {
    family: { id: string };
    child: { id: string };
  };
  const family = `/families/${created.family.id}`;
  const base = `${family}/children/${created.child.id}`;
  await call('POST', `${family}/consents`, {
    kind: 'HEALTH_DATA',
    textVersion: 'draft-1',
    locale: 'uk',
  });
  return {
    email,
    family,
    child: base,
    post: async (path: string, body: unknown) => (await call('POST', path, body)).data,
    get: async (path: string) => (await call('GET', path)).data,
    bytes: async (path: string) => (await call('GET', path)).bytes,
  };
}
