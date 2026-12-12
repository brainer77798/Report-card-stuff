'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { getAppContext, SCHOOL_COOKIE } from '@/lib/auth/session';
import { dbError, fail, ok, zodFail, type ActionResult } from '@/lib/action';
import { createSchoolOnboardingSchema, joinSchoolSchema, splitSubjects } from './schemas';

async function rememberSchool(schoolId: string) {
  (await cookies()).set(SCHOOL_COOKIE, schoolId, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
  });
}

/** Create a new school (or personal workspace). The creator becomes its administrator via a SECURITY DEFINER function — never via client-supplied roles. */
export async function createSchoolOnboardingAction(
  input: unknown,
): Promise<ActionResult<{ redirectTo: string }>> {
  const parsed = createSchoolOnboardingSchema.safeParse(input);
  if (!parsed.success) return zodFail(parsed.error);
  const ctx = await getAppContext();
  if (!ctx) return fail('Please sign in again.');
  const v = parsed.data;
  const supabase = await createClient();

  const { data: schoolId, error } = await supabase.rpc('create_school', {
    p_name: v.schoolName,
    p_kind: v.kind,
    p_timezone: v.timezone,
    p_contact_email: v.contactEmail || undefined,
    p_country: v.country || undefined,
    p_year_name: v.yearName,
    p_year_start: v.yearStart,
    p_year_end: v.yearEnd,
  });
  if (error || !schoolId)
    return fail(dbError(error, 'We could not create your school. Please try again.'));

  const { error: profileError } = await supabase
    .from('profiles')
    .update({
      full_name: v.fullName,
      job_title: v.jobTitle || null,
      teaching_subjects: splitSubjects(v.teachingSubjects),
      timezone: v.timezone,
      onboarding_completed_at: new Date().toISOString(),
    })
    .eq('id', ctx.user.id);
  if (profileError) return fail(dbError(profileError));

  await rememberSchool(schoolId);
  revalidatePath('/', 'layout');
  return ok({ redirectTo: '/dashboard' });
}

/** Join an existing school with an invitation code issued by its administrator or a teacher. */
export async function joinSchoolOnboardingAction(
  input: unknown,
): Promise<ActionResult<{ redirectTo: string }>> {
  const parsed = joinSchoolSchema.safeParse(input);
  if (!parsed.success) return zodFail(parsed.error);
  const ctx = await getAppContext();
  if (!ctx) return fail('Please sign in again.');
  const v = parsed.data;
  const supabase = await createClient();

  const { data: schoolId, error } = await supabase.rpc('accept_invitation', {
    p_token: v.inviteCode,
  });
  if (error || !schoolId)
    return fail(dbError(error, 'That invitation code could not be used.'), {
      inviteCode: 'Invalid, expired or not issued to this email address',
    });

  const { error: profileError } = await supabase
    .from('profiles')
    .update({
      full_name: v.fullName,
      job_title: v.jobTitle || null,
      teaching_subjects: splitSubjects(v.teachingSubjects),
      onboarding_completed_at: new Date().toISOString(),
    })
    .eq('id', ctx.user.id);
  if (profileError) return fail(dbError(profileError));

  await rememberSchool(schoolId);
  revalidatePath('/', 'layout');
  return ok({ redirectTo: '/dashboard' });
}
