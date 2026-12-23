import { toFieldErrors } from '@kp/shared';
import { useMutation } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { type z } from 'zod';
import { ApiError, errorMessageKey } from '../../core/api/errors';
import { useText } from '../../core/i18n/useText';

/** A write that ignores a second tap until the first one is over, even within one frame. */
export function useSubmit<V = void, R = unknown>(
  run: (value: V) => Promise<R>,
  onSuccess?: (result: R, value: V) => void,
  onError?: (error: unknown) => void,
) {
  const busy = useRef(false);
  const mutation = useMutation({
    mutationFn: run,
    onSettled: () => {
      busy.current = false;
    },
  });
  return {
    pending: mutation.isPending,
    error: mutation.error,
    reset: mutation.reset,
    submit(value: V) {
      if (busy.current) return;
      busy.current = true;
      // Given here, they are dropped if the person has left the screen meanwhile: a late
      // answer must not close whatever they are looking at by then.
      mutation.mutate(value, {
        ...(onSuccess ? { onSuccess } : {}),
        ...(onError ? { onError } : {}),
      });
    },
  };
}

/** The server refuses a row above the limit of a list with this field code. */
export const isRowLimit = (error: unknown) =>
  error instanceof ApiError && error.fields.some((field) => field.code === 'limit_reached');

/** Field errors of a form: what the shared schema refuses, then what the server refused. */
export function useFieldErrors(serverError: unknown) {
  const { t } = useText();
  const [local, setLocal] = useState<Record<string, string>>({});
  const server = serverError instanceof ApiError ? serverError.fields : [];

  const fieldError = (name: string): string | null => {
    const code = local[name] ?? server.find((field) => field.path.split('.').pop() === name)?.code;
    if (!code || code === 'limit_reached') return null;
    return t(`errors:fields.${code as 'invalid'}`);
  };

  return {
    fieldError,
    /** The message under the form, for what no field explains. */
    formError(shown: readonly string[]): string | null {
      if (!serverError) return null;
      if (isRowLimit(serverError)) return t('health:limitReached');
      if (server.some((field) => shown.includes(field.path.split('.').pop() ?? ''))) return null;
      return t(errorMessageKey(serverError));
    },
    /** The parsed value, or null after marking the fields that are wrong. */
    check<S extends z.ZodType>(schema: S, value: unknown): z.output<S> | null {
      const parsed = schema.safeParse(value);
      const found = parsed.success
        ? {}
        : Object.fromEntries(
            toFieldErrors(parsed.error, value).map((error) => [error.path, error.code]),
          );
      setLocal(found);
      return parsed.success ? parsed.data : null;
    },
    clear(name: string) {
      setLocal((current) =>
        Object.fromEntries(Object.entries(current).filter(([field]) => field !== name)),
      );
    },
  };
}

/** The last row a form was opened on: deleting it must not blank the screen before it closes. */
export function useKept<T>(row: T | undefined): T | undefined {
  const [kept, setKept] = useState(row);
  if (row !== undefined && row !== kept) setKept(row);
  return row ?? kept;
}
