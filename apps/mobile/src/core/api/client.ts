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
  /** Total time of an ordinary request. */
  timeoutMs?: number;
  /** A transfer is given up after this long without any progress. */
  idleTimeoutMs?: number;
  createXhr?: () => XMLHttpRequest;
}

export const REQUEST_TIMEOUT_MS = 20_000;
export const IDLE_TIMEOUT_MS = 60_000;

export interface RequestOptions<S extends z.ZodType> {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Omit for endpoints without a response body. */
  schema?: S;
  /** False for the public sign-in endpoints. */
  auth?: boolean;
  signal?: AbortSignal;
}

/** A share between 0 and 1; only reported when the total size is known. */
export type ProgressListener = (share: number) => void;

export interface TransferOptions {
  signal?: AbortSignal;
  onProgress?: ProgressListener;
}

export interface UploadOptions<S extends z.ZodType> extends TransferOptions {
  method?: 'POST' | 'PUT';
  /** `FormData` for multipart; bytes or a `Blob` for a raw body, then with `contentType`. */
  body: FormData | Blob | ArrayBuffer | Uint8Array;
  contentType?: string;
  schema?: S;
}

export interface Download {
  data: ArrayBuffer;
  contentType: string | null;
}

interface Result {
  status: number;
  data: unknown;
  /** A body that should be JSON and is not. */
  garbled: boolean;
  retryAfter: number | null;
}

export type ApiClient = ReturnType<typeof createApiClient>;

export function createApiClient(options: ApiClientOptions) {
  const { session } = options;
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const idleTimeoutMs = options.idleTimeoutMs ?? IDLE_TIMEOUT_MS;
  let refreshing: { generation: number; done: Promise<void> } | null = null;

  async function received(
    header: string | null,
    token: string | undefined,
    generation: number,
  ): Promise<void> {
    // A missing or malformed header parses to null and must never wipe anything.
    const access = parseAccessHeader(header);
    if (access && token && session.generation() === generation) await options.onAccess(access);
  }

  function result(status: number, text: string, retry: string | null): Result {
    let data: unknown;
    let garbled = false;
    try {
      data = text ? JSON.parse(text) : undefined;
    } catch {
      garbled = true;
    }
    const retryAfter = Number(retry);
    return { status, data, garbled, retryAfter: retryAfter > 0 ? retryAfter : null };
  }

  async function send(
    path: string,
    init: { method: string; body?: unknown; token?: string; signal?: AbortSignal },
    generation: number,
  ): Promise<Result> {
    const timeout = new AbortController();
    const abort = () => timeout.abort();
    const timer = setTimeout(abort, timeoutMs);
    init.signal?.addEventListener('abort', abort);
    if (init.signal?.aborted) abort();
    let response: Response;
    let text: string;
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
        signal: timeout.signal,
      });
      text = await response.text();
    } catch {
      throw new ApiError('NETWORK', 0);
    } finally {
      clearTimeout(timer);
      init.signal?.removeEventListener('abort', abort);
    }
    await received(response.headers.get(ACCESS_HEADER), init.token, generation);
    return result(response.status, text, response.headers.get('retry-after'));
  }

  /** XHR instead of fetch: React Native reports upload progress only through it. */
  async function transfer(
    path: string,
    init: TransferOptions & {
      method: string;
      body?: unknown;
      contentType?: string | undefined;
      binary: boolean;
      token: string | undefined;
    },
    generation: number,
  ): Promise<Result & { contentType: string | null }> {
    const xhr = options.createXhr?.() ?? new XMLHttpRequest();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const abort = () => xhr.abort();
    const alive = () => {
      clearTimeout(timer);
      timer = setTimeout(abort, idleTimeoutMs);
    };
    const progress = (event: ProgressEvent) => {
      alive();
      if (event.lengthComputable && event.total > 0) init.onProgress?.(event.loaded / event.total);
    };
    try {
      await new Promise<void>((resolve, reject) => {
        const fail = () => reject(new ApiError('NETWORK', 0));
        xhr.open(init.method, `${options.baseUrl}/v1${path}`);
        xhr.withCredentials = false;
        xhr.responseType = init.binary ? 'arraybuffer' : 'text';
        xhr.setRequestHeader('accept', init.binary ? '*/*' : 'application/json');
        if (init.contentType) xhr.setRequestHeader('content-type', init.contentType);
        if (init.token) xhr.setRequestHeader('authorization', `Bearer ${init.token}`);
        xhr.onload = () => resolve();
        xhr.onerror = fail;
        xhr.onabort = fail;
        if (init.binary) xhr.onprogress = progress;
        else {
          xhr.onprogress = alive;
          if (xhr.upload) xhr.upload.onprogress = progress;
        }
        init.signal?.addEventListener('abort', abort);
        if (init.signal?.aborted) return fail();
        alive();
        xhr.send((init.body ?? null) as XMLHttpRequestBodyInit | null);
      });
    } finally {
      clearTimeout(timer);
      init.signal?.removeEventListener('abort', abort);
    }
    await received(xhr.getResponseHeader(ACCESS_HEADER), init.token, generation);
    const retry = xhr.getResponseHeader('retry-after');
    const contentType = xhr.getResponseHeader('content-type');
    if (!init.binary) return { ...result(xhr.status, xhr.responseText, retry), contentType };
    if (xhr.status >= 200 && xhr.status < 300) {
      const data = xhr.response as ArrayBuffer;
      return { status: xhr.status, data, garbled: false, retryAfter: null, contentType };
    }
    return {
      ...result(xhr.status, new TextDecoder().decode(xhr.response as ArrayBuffer), retry),
      contentType,
    };
  }

  function toError(failed: Result): ApiError {
    const parsed = errorResponseSchema.safeParse(failed.data);
    if (!parsed.success) return new ApiError('BAD_RESPONSE', failed.status, [], failed.retryAfter);
    const { code, fields, requestId } = parsed.data.error;
    return new ApiError(code, failed.status, fields, failed.retryAfter, requestId);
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

  const expired = (error: ApiError) =>
    error.code === 'ACCESS_TOKEN_EXPIRED' || error.code === 'UNAUTHENTICATED';

  const renew = (refreshToken: string, generation: number) =>
    send('/auth/refresh', { method: 'POST', body: { refreshToken } }, generation);

  async function rotate(generation: number): Promise<void> {
    const current = session.tokens();
    if (!current) throw new ApiError('UNAUTHENTICATED', 401);
    const answer = await renew(current.refreshToken, generation);
    if (answer.status !== 200) {
      const error = toError(answer);
      await revokeIfTold(error, generation);
      throw error;
    }
    const tokens = refreshResponseSchema.safeParse(answer.data);
    if (!tokens.success) throw new ApiError('BAD_RESPONSE', answer.status);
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

  /** The path every call takes: one refresh and one retry, revocation, stale answers. */
  async function exchange<R extends Result, S extends z.ZodType>(
    perform: (token: string | undefined, generation: number) => Promise<R>,
    auth: boolean,
    schema: S | undefined,
  ): Promise<{ answer: R; data: z.output<S> }> {
    const generation = session.generation();
    const attempt = async () => {
      const token = auth ? session.tokens()?.accessToken : undefined;
      if (auth && !token) throw new ApiError('UNAUTHENTICATED', 401);
      return { token, answer: await perform(token, generation) };
    };
    // An answer for a session that is over must not reach the next one.
    const assertCurrent = () => {
      if (auth && session.generation() !== generation) throw new ApiError('UNAUTHENTICATED', 401);
    };

    const first = await attempt();
    let { answer } = first;
    if (auth && answer.status === 401 && expired(toError(answer))) {
      // Another request may have rotated the pair while this one was in flight.
      if (session.tokens()?.accessToken === first.token) await refresh(generation);
      assertCurrent();
      ({ answer } = await attempt());
    }
    assertCurrent();

    if (answer.status < 200 || answer.status >= 300) {
      const error = toError(answer);
      await revokeIfTold(error, generation);
      throw error;
    }
    // For example a captive portal answering 200 with a page of its own.
    if (answer.garbled) throw new ApiError('BAD_RESPONSE', answer.status);
    if (!schema) return { answer, data: undefined as z.output<S> };
    const parsed = schema.safeParse(answer.data);
    if (!parsed.success) throw new ApiError('BAD_RESPONSE', answer.status);
    return { answer, data: parsed.data };
  }

  async function request<S extends z.ZodType = z.ZodUndefined>(
    path: string,
    { method = 'GET', body, schema, auth = true, signal }: RequestOptions<S> = {},
  ): Promise<z.output<S>> {
    const perform = (token: string | undefined, generation: number) =>
      send(path, { method, body, token, signal }, generation);
    return (await exchange(perform, auth, schema)).data;
  }

  async function upload<S extends z.ZodType = z.ZodUndefined>(
    path: string,
    { method = 'POST', schema, ...rest }: UploadOptions<S>,
  ): Promise<z.output<S>> {
    const perform = (token: string | undefined, generation: number) =>
      transfer(path, { ...rest, method, token, binary: false }, generation);
    return (await exchange(perform, true, schema)).data;
  }

  /** `contentTypes`: what the caller can show, such as `application/pdf` or `image/*`. */
  async function download(
    path: string,
    contentTypes: readonly string[],
    rest: TransferOptions = {},
  ): Promise<Download> {
    const perform = (token: string | undefined, generation: number) =>
      transfer(path, { ...rest, method: 'GET', token, binary: true }, generation);
    const { answer } = await exchange(perform, true, undefined);
    // A captive portal answers 200 with a page of its own: that is not the file.
    const type = answer.contentType?.split(';')[0]!.trim().toLowerCase() ?? '';
    const accepted = contentTypes.some((expected) =>
      expected.endsWith('/*') ? type.startsWith(expected.slice(0, -1)) : type === expected,
    );
    if (!accepted) throw new ApiError('BAD_RESPONSE', answer.status);
    return { data: answer.data as ArrayBuffer, contentType: answer.contentType };
  }

  /**
   * Ends a session the device has already forgotten: it uses the tokens it is given and touches
   * nothing of the current one.
   */
  async function revokeSession(tokens: TokenPair): Promise<void> {
    const NO_SESSION = -1;
    const logout = (token: string) => send('/auth/logout', { method: 'POST', token }, NO_SESSION);
    const answer = await logout(tokens.accessToken);
    if (answer.status !== 401 || !expired(toError(answer))) return;
    const renewed = refreshResponseSchema.safeParse(
      (await renew(tokens.refreshToken, NO_SESSION)).data,
    );
    if (renewed.success) await logout(renewed.data.accessToken);
  }

  return { request, upload, download, revokeSession };
}
