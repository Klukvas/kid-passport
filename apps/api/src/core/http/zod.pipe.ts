import { type PipeTransform } from '@nestjs/common';
import { type z } from 'zod';
import { ApiError } from './errors.js';
import { toFieldErrors } from './field-errors.js';

/** `@Body(zod(schema)) body: z.infer<typeof schema>`, likewise for `@Param` and `@Query`. */
export const zod = <T extends z.ZodType>(schema: T): PipeTransform<unknown, z.output<T>> => ({
  transform(value: unknown) {
    const result = schema.safeParse(value);
    if (!result.success)
      throw new ApiError('VALIDATION', { fields: toFieldErrors(result.error, value) });
    return result.data;
  },
});
