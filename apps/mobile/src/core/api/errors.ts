import { ERROR_CODES, type ErrorCode, type FieldError } from '@kp/shared';

export type ApiErrorCode = ErrorCode | 'NETWORK' | 'BAD_RESPONSE';

export class ApiError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    readonly status: number,
    readonly fields: readonly FieldError[] = [],
    readonly retryAfter: number | null = null,
    readonly requestId: string | null = null,
  ) {
    super(code);
    this.name = 'ApiError';
  }
}

/** How the API answers a wrong, used or expired login code. */
export const isWrongCode = (error: unknown) =>
  error instanceof ApiError &&
  error.code === 'VALIDATION' &&
  error.fields.some((field) => field.code === 'invalid_code');

/** The dictionary key (with namespace) for anything a request can throw. */
export function errorMessageKey(error: unknown) {
  if (error instanceof ApiError) {
    if (error.code === 'NETWORK') return 'common:states.offlineAction' as const;
    const code = ERROR_CODES.find((known) => known === error.code);
    if (code) return `errors:${code}` as const;
  }
  return 'errors:unknown' as const;
}
