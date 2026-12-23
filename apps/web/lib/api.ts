import { errorResponseSchema, ERROR_CODES, type FieldError } from '@kp/shared';
import { type z } from 'zod';

export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    readonly fields: readonly FieldError[] = [],
  ) {
    super(code);
  }
}

/** Requests of the site: same origin through the `/api` proxy, session in an HttpOnly cookie. */
export async function api<S extends z.ZodType = z.ZodUndefined>(
  path: string,
  options: { method?: 'GET' | 'POST'; body?: unknown; csrfToken?: string; schema?: S } = {},
): Promise<z.output<S>> {
  const { method = 'GET', body, csrfToken, schema } = options;
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(csrfToken ? { 'x-csrf-token': csrfToken } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError('NETWORK', 0);
  }
  const data: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const parsed = errorResponseSchema.safeParse(data);
    throw parsed.success
      ? new ApiError(parsed.data.error.code, response.status, parsed.data.error.fields)
      : new ApiError('BAD_RESPONSE', response.status);
  }
  if (!schema) return undefined as z.output<S>;
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new ApiError('BAD_RESPONSE', response.status);
  return parsed.data;
}

/** How the API answers a wrong, used or expired login code. */
export const isWrongCode = (error: unknown) =>
  error instanceof ApiError &&
  error.code === 'VALIDATION' &&
  error.fields.some((field) => field.code === 'invalid_code');

export function errorKey(error: unknown) {
  const code = error instanceof ApiError ? error.code : null;
  if (code === 'NETWORK') return 'common:states.offlineAction' as const;
  const known = ERROR_CODES.find((item) => item === code);
  return known ? (`errors:${known}` as const) : ('errors:unknown' as const);
}
