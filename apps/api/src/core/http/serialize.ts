import { type z } from 'zod';

/**
 * Every response body goes through its schema, so a field the schema does not declare cannot
 * leave the server: strict schemas reject it, plain ones drop it. The role-specific schemas of
 * @kp/shared are passed in by the caller. A mismatch is a server bug and becomes 500.
 */
export function serialize<T extends z.ZodType>(schema: T, value: z.input<T>): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    // Paths and codes only: the values are personal data.
    const where = result.error.issues.map((i) => `${i.path.join('.')}:${i.code}`).join(', ');
    throw new Error(`response does not match its schema (${where})`);
  }
  return result.data;
}
