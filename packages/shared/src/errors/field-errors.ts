import { type ZodError } from 'zod';
import { FIELD_ERROR_CODES, type FieldErrorCode } from './index.js';

export interface FieldError {
  path: string;
  code: FieldErrorCode;
}

type Issue = ZodError['issues'][number];

const isFieldErrorCode = (value: string): value is FieldErrorCode =>
  (FIELD_ERROR_CODES as readonly string[]).includes(value);

function valueAt(input: unknown, path: Issue['path']): unknown {
  return path.reduce<unknown>(
    (value, key) => (value as Record<PropertyKey, unknown> | null | undefined)?.[key],
    input,
  );
}

/** Zod drops the input from issues, so without `input` only the message tells a missing value. */
function isMissing(issue: Issue, input: unknown): boolean {
  if (input !== undefined) return valueAt(input, issue.path) === undefined;
  return issue.code === 'invalid_type' && issue.message.endsWith('received undefined');
}

function codeOf(issue: Issue, input: unknown): FieldErrorCode {
  if (isMissing(issue, input)) return 'required';
  if (isFieldErrorCode(issue.message)) return issue.message;
  if (issue.code === 'too_big' || issue.code === 'too_small') {
    if (issue.origin !== 'string' && issue.origin !== 'array') return 'invalid';
    return issue.code === 'too_big' ? 'too_long' : 'too_short';
  }
  return 'invalid';
}

/** The `fields` of a VALIDATION response. Pass the parsed `input` to detect every missing value. */
export function toFieldErrors(error: ZodError, input?: unknown): FieldError[] {
  return error.issues.flatMap((issue) => {
    const path = issue.path.map(String);
    if (issue.code === 'unrecognized_keys') {
      return issue.keys.map((key) => ({
        path: [...path, key].join('.'),
        code: 'invalid' as const,
      }));
    }
    return [{ path: path.join('.'), code: codeOf(issue, input) }];
  });
}
