import {
  ACCESS_HEADER,
  errorResponseSchema,
  parseAccessHeader,
  refreshResponseSchema,
  type AccessFingerprint,
  type TokenPair,
} from '@kp/shared';
import { type z } from 'zod';
import { ApiError } from './errors';

export interface ApiSession {
  /** Changes on every sign-in and sign-out, so late responses cannot touch a newer session. */
  generation(): number;
  tokens(): TokenPair | null;
  saveTokens(tokens: TokenPair): Promise<void>;
}

export interface ApiClientOptions {
  baseUrl: string;
  fetch: typeof fetch;
  session: ApiSession;
  /** The server said SESSION_REVOKED: everything on the device has to go. */
  onRevoked(): Promise<void>;
  onAccess(entries: AccessFingerprint[]): Promise<void>;
}

export interface RequestOptions<S extends z.ZodType> {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Omit for endpoints without a response body. */
  schema?: S;
  /** False for the public sign-in endpoints. */
  auth?: boolean;
  signal?: AbortSignal;
}

export type ApiClient = ReturnType<typeof createApiClient>;

export function createApiClient(options: ApiClientOptions) {
  const { session } = options;
  let refreshing: { generation: number; done: Promise<void> } | null = null;

  async function send(
    path: string,
    init: { method: string; body?: unknown; token?: string; signal?: AbortSignal },
    generation: number,
  ): Promise<{ status: number; data: unknown; retryAfter: number | null }> {
    let response: Response;
    try {
      response = await options.fetch(`${options.baseUrl}/v1${path}`, {
        method: init.method,
        // Bearer requests never carry cookies.
        credentials: 'omit',
        headers: {
          accept: 'application/json',
          ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
        },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
        ...(init.signal ? { signal: init.signal } : {}),
      });
    } catch {
      throw new ApiError('NETWORK', 0);
    }

    // A missing or malformed header parses to null and must never wipe anything.
    const access = parseAccessHeader(response.headers.get(ACCESS_HEADER));
    if (access && init.token && session.generation() === generation) {
      await options.onAccess(access);
    }

    let data: unknown;
    try {
      const text = await response.text();
      data = text ? JSON.parse(text) : undefined;
    } catch {
      data = undefined;
    }
    const retryAfter = Number(response.headers.get('retry-after'));
    return { status: response.status, data, retryAfter: retryAfter > 0 ? retryAfter : null };
  }

  function toError(result: { status: number; data: unknown; retryAfter: number | null }): ApiError {
    const parsed = errorResponseSchema.safeParse(result.data);
    if (!parsed.success) return new ApiError('BAD_RESPONSE', result.status, [], result.retryAfter);
    const { code, fields, requestId } = parsed.data.error;
    return new ApiError(code, result.status, fields, result.retryAfter, requestId);
  }

  async function revokeIfTold(error: ApiError, generation: number): Promise<void> {
    if (
      error.status === 401 &&
      error.code === 'SESSION_REVOKED' &&
      session.generation() === generation
    ) {
      await options.onRevoked();
    }
  }

  async function rotate(generation: number): Promise<void> {
    const current = session.tokens();
    if (!current) throw new ApiError('UNAUTHENTICATED', 401);
    const result = await send(
      '/auth/refresh',
      { method: 'POST', body: { refreshToken: current.refreshToken } },
      generation,
    );
    if (result.status !== 200) {
      const error = toError(result);
      await revokeIfTold(error, generation);
      throw error;
    }
    const tokens = refreshResponseSchema.safeParse(result.data);
    if (!tokens.success) throw new ApiError('BAD_RESPONSE', result.status);
    if (session.generation() === generation) await session.saveTokens(tokens.data);
  }

  /** One refresh at a time: parallel requests wait for the same rotation. */
  function refresh(generation: number): Promise<void> {
    if (refreshing?.generation === generation) return refreshing.done;
    const done = rotate(generation).finally(() => {
      if (refreshing?.done === done) refreshing = null;
    });
    refreshing = { generation, done };
    return done;
  }

  async function request<S extends z.ZodType = z.ZodUndefined>(
    path: string,
    { method = 'GET', body, schema, auth = true, signal }: RequestOptions<S> = {},
  ): Promise<z.output<S>> {
    const generation = session.generation();
    const attempt = () => {
      const token = auth ? session.tokens()?.accessToken : undefined;
      if (auth && !token) throw new ApiError('UNAUTHENTICATED', 401);
      return send(path, { method, body, token, signal }, generation).then((result) => ({
        ...result,
        token,
      }));
    };

    let result = await attempt();
    if (auth && result.status === 401) {
      const error = toError(result);
      if (error.code === 'ACCESS_TOKEN_EXPIRED' || error.code === 'UNAUTHENTICATED') {
        // Another request may have rotated the pair while this one was in flight.
        if (session.tokens()?.accessToken === result.token) await refresh(generation);
        if (session.generation() !== generation) throw new ApiError('UNAUTHENTICATED', 401);
        result = await attempt();
      }
    }

    if (result.status < 200 || result.status >= 300) {
      const error = toError(result);
      await revokeIfTold(error, generation);
      throw error;
    }
    if (!schema) return undefined as z.output<S>;
    const parsed = schema.safeParse(result.data);
    if (!parsed.success) throw new ApiError('BAD_RESPONSE', result.status);
    return parsed.data;
  }

  return { request };
}
