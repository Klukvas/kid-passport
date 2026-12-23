import { ERROR_STATUS, type ErrorCode, type FieldErrorCode } from '@kp/shared';

// INTERNAL joins ERROR_CODES in @kp/shared; this local entry can go once it has.
export type ApiErrorCode = ErrorCode | 'INTERNAL';

export const statusOf = (code: ApiErrorCode): number =>
  code === 'INTERNAL' ? 500 : ERROR_STATUS[code];

export interface FieldError {
  path: string;
  code: FieldErrorCode;
}

export class ApiError extends Error {
  readonly fields?: FieldError[];
  readonly retryAfterSeconds?: number;

  constructor(
    readonly code: ApiErrorCode,
    details: { fields?: FieldError[]; retryAfterSeconds?: number } = {},
  ) {
    super(code);
    this.name = 'ApiError';
    this.fields = details.fields;
    this.retryAfterSeconds = details.retryAfterSeconds;
  }
}
