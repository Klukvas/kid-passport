import { FIELD_ERROR_CODES, type FieldErrorCode } from '@kp/shared';
import { type z } from 'zod';
import { type FieldError } from './errors.js';

/** The only zod-to-API mapping in the server; replaceable by `toFieldErrors` from @kp/shared. */
export function toFieldErrors(error: z.ZodError): FieldError[] {
  return error.issues.flatMap((issue): FieldError[] => {
    const path = issue.path.map(String);
    if (issue.code === 'unrecognized_keys') {
      return issue.keys.map((key) => ({ path: [...path, key].join('.'), code: 'invalid' }));
    }
    return [{ path: path.join('.'), code: codeOf(issue) }];
  });
}

function codeOf(issue: z.core.$ZodIssue): FieldErrorCode {
  const known = FIELD_ERROR_CODES.find((code) => code === issue.message);
  if (known) return known;
  if (issue.code === 'invalid_type' && issue.message.endsWith('received undefined')) {
    return 'required';
  }
  if (issue.code === 'too_small') return 'too_short';
  if (issue.code === 'too_big') return 'too_long';
  return 'invalid';
}
