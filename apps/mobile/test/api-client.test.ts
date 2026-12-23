import { ACCESS_HEADER, type TokenPair } from '@kp/shared';
import { z } from 'zod';
import { createApiClient } from '../src/core/api/client';
import { ApiError, errorMessageKey } from '../src/core/api/errors';

const FAMILY = '11111111-1111-4111-8111-111111111111';
const pair = (n: number): TokenPair => ({
  accessToken: `access-${n}`,
  accessExpiresAt: '2030-01-01T00:00:00.000Z',
  refreshToken: `refresh-${n}`,
});

function reply(status: number, body?: unknown, headers: Record<string, string> = {}) {
  return {
    status,
    headers: new Headers(headers),
    text: async () => (typeof body === 'string' ? body : body ? JSON.stringify(body) : ''),
  } as unknown as Response;
}
const failure = (status: number, code: string) =>
  reply(status, { error: { code, requestId: 'r' } });

function setup(handler: (path: string, token: string | null) => Response | Promise<Response>) {
  let tokens: TokenPair | null = pair(1);
  let generation = 0;
  const calls: string[] = [];
  const onRevoked = jest.fn(async () => {
    generation += 1;
    tokens = null;
  });
  const onAccess = jest.fn(async () => {});
  const client = createApiClient({
    baseUrl: '',
    fetch: (async (url: string, init: RequestInit) => {
      const headers = init.headers as Record<string, string>;
      calls.push(url);
      return handler(url, headers.authorization ?? null);
    }) as unknown as typeof fetch,
    session: {
      generation: () => generation,
      tokens: () => tokens,
      saveTokens: async (next) => {
        tokens = next;
      },
    },
    onRevoked,
    onAccess,
  });
  return { client, calls, onRevoked, onAccess, tokens: () => tokens };
}

const schema = z.object({ ok: z.boolean() });

// An expired token and one superseded by a rotation answer differently.
describe.each(['ACCESS_TOKEN_EXPIRED', 'UNAUTHENTICATED'])('on 401 %s', (code) => {
  it('refreshes once for parallel requests and retries them with the new token', async () => {
    const { client, calls, tokens, onRevoked } = setup(async (url, token) => {
      if (url === '/v1/auth/refresh') return reply(200, pair(2));
      return token === 'Bearer access-2' ? reply(200, { ok: true }) : failure(401, code);
    });
    const results = await Promise.all([1, 2, 3].map(() => client.request('/me', { schema })));
    expect(results).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(calls.filter((url) => url === '/v1/auth/refresh')).toHaveLength(1);
    expect(tokens()).toEqual(pair(2));
    expect(onRevoked).not.toHaveBeenCalled();
  });

  it('retries only once and keeps the session when the answer does not change', async () => {
    const { client, calls, onRevoked } = setup((url) =>
      url === '/v1/auth/refresh' ? reply(200, pair(2)) : failure(401, code),
    );
    await expect(client.request('/me', { schema })).rejects.toMatchObject({ code });
    expect(calls).toEqual(['/v1/me', '/v1/auth/refresh', '/v1/me']);
    expect(onRevoked).not.toHaveBeenCalled();
  });
});

it.each([
  ['a server error', () => failure(500, 'INTERNAL')],
  ['a rate limit', () => failure(429, 'RATE_LIMITED')],
  ['a proxy page', () => reply(502, '<html></html>')],
  ['a captive portal 401', () => reply(401, '<html></html>')],
  [
    'a dropped connection',
    () => {
      throw new TypeError('offline');
    },
  ],
])('keeps everything after %s on a request and on refresh', async (_name, answer) => {
  for (const failing of ['/v1/me', '/v1/auth/refresh']) {
    const context = setup((url) => {
      if (url === failing) return answer();
      return failure(401, 'ACCESS_TOKEN_EXPIRED');
    });
    await expect(context.client.request('/me', { schema })).rejects.toBeInstanceOf(ApiError);
    expect(context.onRevoked).not.toHaveBeenCalled();
    expect(context.onAccess).not.toHaveBeenCalled();
    expect(context.tokens()).toEqual(pair(1));
  }
});

it('wipes on SESSION_REVOKED from a request', async () => {
  const context = setup(() => failure(401, 'SESSION_REVOKED'));
  await expect(context.client.request('/me', { schema })).rejects.toMatchObject({
    code: 'SESSION_REVOKED',
  });
  expect(context.onRevoked).toHaveBeenCalledTimes(1);
  expect(context.calls).toHaveLength(1);
});

it('wipes on SESSION_REVOKED from the refresh', async () => {
  const context = setup((url) =>
    url === '/v1/auth/refresh'
      ? failure(401, 'SESSION_REVOKED')
      : failure(401, 'ACCESS_TOKEN_EXPIRED'),
  );
  await expect(context.client.request('/me', { schema })).rejects.toBeInstanceOf(ApiError);
  expect(context.onRevoked).toHaveBeenCalledTimes(1);
});

it('passes a valid access header on, also from error responses', async () => {
  const header = { [ACCESS_HEADER]: `${FAMILY}:3:NANNY` };
  const context = setup(() => reply(403, { error: { code: 'FORBIDDEN', requestId: 'r' } }, header));
  await expect(context.client.request('/me', { schema })).rejects.toBeInstanceOf(ApiError);
  expect(context.onAccess).toHaveBeenCalledWith([{ familyId: FAMILY, version: 3, role: 'NANNY' }]);
});

it.each([
  ['missing', {}],
  ['empty', { [ACCESS_HEADER]: '' }],
  ['malformed', { [ACCESS_HEADER]: 'garbage' }],
])('ignores a %s access header', async (_name, headers) => {
  const context = setup(() => reply(200, { ok: true }, headers as Record<string, string>));
  await context.client.request('/me', { schema });
  expect(context.onAccess).not.toHaveBeenCalled();
});

it('rejects a response that does not match the shared schema', async () => {
  const context = setup(() => reply(200, { ok: 'yes' }));
  await expect(context.client.request('/me', { schema })).rejects.toMatchObject({
    code: 'BAD_RESPONSE',
  });
});

it('maps errors to dictionary keys', () => {
  expect(errorMessageKey(new ApiError('PLAN_LIMIT', 402))).toBe('errors:PLAN_LIMIT');
  expect(errorMessageKey(new ApiError('NETWORK', 0))).toBe('common:states.offlineAction');
  expect(errorMessageKey(new ApiError('BAD_RESPONSE', 200))).toBe('errors:unknown');
  expect(errorMessageKey(new Error('x'))).toBe('errors:unknown');
});

/** A fetch that answers nothing until it is aborted, like a connection that has stalled. */
const stalled = (signal?: AbortSignal) =>
  new Promise<Response>((_resolve, reject) =>
    signal?.addEventListener('abort', () => reject(new Error('aborted'))),
  );

it.each(['/v1/me', '/v1/auth/refresh'])(
  'gives up on %s after the timeout',
  async (hanging) => {
    const client = createApiClient({
      baseUrl: '',
      timeoutMs: 20,
      fetch: (async (url: string, init: RequestInit) =>
        url === hanging
          ? stalled(init.signal ?? undefined)
          : failure(401, 'ACCESS_TOKEN_EXPIRED')) as unknown as typeof fetch,
      session: { generation: () => 0, tokens: () => pair(1), saveTokens: async () => {} },
      onRevoked: async () => {},
      onAccess: async () => {},
    });
    await expect(client.request('/me', { schema })).rejects.toMatchObject({ code: 'NETWORK' });
  },
  1000,
);

it('takes a page of HTML for a failed write, not a done one', async () => {
  const context = setup(() => reply(200, '<html>portal</html>'));
  await expect(context.client.request('/me/devices', { method: 'PUT' })).rejects.toMatchObject({
    code: 'BAD_RESPONSE',
  });
});

it('drops an answer that arrives after the session has ended', async () => {
  let release: (value: Response) => void = () => {};
  const context = setup((url) =>
    url === '/v1/slow'
      ? new Promise<Response>((resolve) => (release = resolve))
      : failure(401, 'SESSION_REVOKED'),
  );
  const slow = context.client.request('/slow', { schema });
  await expect(context.client.request('/me', { schema })).rejects.toBeInstanceOf(ApiError);
  release(reply(200, { ok: true }));
  await expect(slow).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
});
