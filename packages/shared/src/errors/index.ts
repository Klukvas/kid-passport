export const ERROR_STATUS = {
  VALIDATION: 400,
  UNAUTHENTICATED: 401,
  ACCESS_TOKEN_EXPIRED: 401,
  SESSION_REVOKED: 401,
  PLAN_REQUIRED: 402,
  PLAN_LIMIT: 402,
  CHILD_READ_ONLY: 402,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  CONSENT_REQUIRED: 409,
  ALREADY_SUBSCRIBED: 409,
  ALREADY_RESERVED: 409,
  PARENT_LIMIT: 409,
  FILE_TOO_LARGE: 413,
  FILE_TYPE: 415,
  RATE_LIMITED: 429,
  INTERNAL: 500,
  PROVIDER_UNAVAILABLE: 502,
  UNAVAILABLE: 503,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;
export const ERROR_CODES = Object.keys(ERROR_STATUS) as [ErrorCode, ...ErrorCode[]];

export const FIELD_ERROR_CODES = [
  'required',
  'invalid',
  'too_short',
  'too_long',
  'limit_reached',
  'already_exists',
  'invalid_email',
  'invalid_code',
  'invalid_date',
  'date_in_future',
  'invalid_time',
  'invalid_timezone',
  'invalid_phone',
] as const;
export type FieldErrorCode = (typeof FIELD_ERROR_CODES)[number];

export * from './field-errors.js';
