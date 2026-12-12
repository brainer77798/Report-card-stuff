import type { ZodError } from 'zod';

export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string; fieldErrors?: Record<string, string>; code?: string };

export const ok = <T = undefined>(data?: T): ActionResult<T> => ({ ok: true, data: data as T });
export const fail = (
  error: string,
  fieldErrors?: Record<string, string>,
  code?: string,
): ActionResult<never> => ({ ok: false, error, fieldErrors, code });

export function zodFail(err: ZodError): ActionResult<never> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.path.join('.') || '_';
    fieldErrors[key] ??= issue.message;
  }
  return fail('Please correct the highlighted fields.', fieldErrors);
}

interface DbErrorLike {
  message?: string;
  code?: string;
}

/**
 * Converts Postgres/PostgREST errors into user-safe text. Messages raised by our own database functions
 * (errcode P0001) are written to be shown to users; everything else is replaced with a generic sentence.
 */
export function dbError(
  error: DbErrorLike | null | undefined,
  fallback = 'Something went wrong. Please try again.',
): string {
  if (!error) return fallback;
  switch (error.code) {
    case 'P0001':
      return error.message ?? fallback;
    case '42501':
      return error.message && /verify your email|not authorized/i.test(error.message)
        ? error.message
        : 'You do not have permission to do that.';
    case '23505':
      return 'That already exists.';
    case '23503':
      return 'This item is linked to other records. Remove those first or choose a valid option.';
    case '23514':
      return 'One of the values is outside the allowed range.';
    case '23502':
      return 'A required value is missing.';
    case 'PGRST116':
      return 'That record could not be found, or you do not have access to it.';
    default:
      if (error.message && /row-level security/i.test(error.message))
        return 'You do not have permission to do that.';
      return fallback;
  }
}
