import 'server-only';
import { fail, type ActionResult } from '@/lib/action';
import { assertCan, ForbiddenError, getAppContext, type AppContext } from '@/lib/auth/session';
import type { Action } from '@/lib/permissions';

/**
 * Resolves the caller's context for a school-scoped server action and checks the permission matrix.
 * The database still enforces RLS and column grants; this is the early, readable refusal.
 */
export async function authorize(
  action: Action,
): Promise<AppContext & { school: NonNullable<AppContext['school']> }> {
  const ctx = await getAppContext();
  if (!ctx) throw new ForbiddenError('Please sign in again.');
  if (!ctx.school) throw new ForbiddenError('Select a school first.');
  assertCan(ctx, action);
  return ctx as AppContext & { school: NonNullable<AppContext['school']> };
}

/** Wraps an action body so unexpected errors become a friendly, non-leaking result. */
export async function run<R extends { ok: boolean }>(body: () => Promise<R>): Promise<R> {
  try {
    return await body();
  } catch (err) {
    if (err instanceof ForbiddenError) return fail(err.message) as unknown as R;
    console.error('[gradepilot:action]', err instanceof Error ? err.message : 'unknown error');
    return fail('Something went wrong. Please try again.') as unknown as R;
  }
}
export type { ActionResult };

/** Plain-text mapping for PostgREST errors that should not leak internals. */
export function userFacing(
  error: { code?: string; message?: string } | null | undefined,
  fallback?: string,
): string {
  if (!error) return fallback ?? 'Something went wrong. Please try again.';
  if (error.code === 'P0001' && error.message) return error.message;
  if (error.code === '42501') return 'You do not have permission to do that.';
  if (error.code === '23505') return 'That already exists.';
  if (error.code === '23503')
    return 'This record is linked to other records and cannot be changed that way.';
  if (error.message && /row-level security/i.test(error.message))
    return 'You do not have permission to do that.';
  return fallback ?? 'Something went wrong. Please try again.';
}
