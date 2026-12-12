'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { fail, ok, type ActionResult } from '@/lib/action';
import { getAppContext, SCHOOL_COOKIE } from '@/lib/auth/session';
import { uuidSchema } from '@/lib/validations/common';

/** Switches the active school. The id is validated against the caller's real memberships. */
export async function switchSchoolAction(schoolId: string): Promise<ActionResult> {
  const ctx = await getAppContext();
  if (!ctx) return fail('Please sign in again.');
  const parsed = uuidSchema.safeParse(schoolId);
  if (!parsed.success || !ctx.memberships.some((m) => m.schoolId === parsed.data))
    return fail('You are not a member of that school.');
  (await cookies()).set(SCHOOL_COOKIE, parsed.data, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
  });
  revalidatePath('/', 'layout');
  return ok();
}
