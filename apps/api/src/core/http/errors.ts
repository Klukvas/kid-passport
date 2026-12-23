import { type ErrorCode, type FieldError } from '@kp/shared';

export class ApiError extends Error {
  readonly fields?: FieldError[];
  readonly retryAfterSeconds?: number;

  constructor(
    readonly code: ErrorCode,
    details: { fields?: FieldError[]; retryAfterSeconds?: number } = {},
  ) {
    super(code);
    this.name = 'ApiError';
    this.fields = details.fields;
    this.retryAfterSeconds = details.retryAfterSeconds;
  }
}
