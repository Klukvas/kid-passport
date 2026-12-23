import { type ErrorCode, type FieldError, type RemovalPreview } from '@kp/shared';

export class ApiError extends Error {
  readonly fields?: FieldError[];
  readonly retryAfterSeconds?: number;
  /** What the person has to be shown again before they confirm. */
  readonly preview?: RemovalPreview;

  constructor(
    readonly code: ErrorCode,
    details: {
      fields?: FieldError[];
      retryAfterSeconds?: number;
      preview?: RemovalPreview;
    } = {},
  ) {
    super(code);
    this.name = 'ApiError';
    this.fields = details.fields;
    this.retryAfterSeconds = details.retryAfterSeconds;
    this.preview = details.preview;
  }
}
