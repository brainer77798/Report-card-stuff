'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { fail, ok, zodFail, type ActionResult } from '@/lib/action';
import { getAuthUser } from '@/lib/auth/session';
import { clearPending, getPending, setPending } from '@/lib/auth/pending';
import { rateLimit } from '@/lib/auth/rate-limit';
import { otpSchema } from '@/lib/validations/common';
import {
  emailChangeSchema,
  notificationPrefsSchema,
  passwordChangeSchema,
  profileSchema,
} from '@/lib/validations/domain';
import { userFacing } from '@/lib/server/guard';

async function signedInUser() {
  const user = await getAuthUser();
  if (!user) return null;
  return user.email_confirmed_at ? user : null;
}

const NOT_SIGNED_IN = 'Your session has ended. Sign in again.';

export async function updateProfileAction(input: unknown): Promise<ActionResult> {
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) return zodFail(parsed.error);
  const user = await signedInUser();
  if (!user) return fail(NOT_SIGNED_IN);
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase
    .from('profiles')
    .update({
      full_name: v.fullName,
      job_title: v.jobTitle || null,
      bio: v.bio || null,
      teaching_subjects: (v.teachingSubjects ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 20),
      timezone: v.timezone,
      theme: v.theme,
    })
    .eq('id', user.id);
  if (error) return fail(userFacing(error, 'Your profile could not be saved.'));
  revalidatePath('/', 'layout');
  return ok();
}

export async function updateNotificationPrefsAction(input: unknown): Promise<ActionResult> {
  const parsed = notificationPrefsSchema.safeParse(input);
  if (!parsed.success) return zodFail(parsed.error);
  const user = await signedInUser();
  if (!user) return fail(NOT_SIGNED_IN);
  const supabase = await createClient();
  const { error } = await supabase
    .from('notification_preferences')
    .upsert(
      { user_id: user.id, ...parsed.data, updated_at: new Date().toISOString() },
      { onConflict: 'user_id' },
    );
  if (error) return fail(userFacing(error, 'Your notification settings could not be saved.'));
  return ok();
}

export async function changePasswordAction(input: unknown): Promise<ActionResult> {
  const parsed = passwordChangeSchema.safeParse(input);
  if (!parsed.success) return zodFail(parsed.error);
  const user = await signedInUser();
  if (!user || !user.email) return fail(NOT_SIGNED_IN);
  // Limit guesses at the current password: 5 attempts per 15 minutes per account.
  if (!(await rateLimit('pw_change', user.id, 5, 900)))
    return fail('Too many attempts. Wait 15 minutes and try again.');

  const supabase = await createClient();
  // Re-authenticating proves the person at the keyboard knows the current password before it can be replaced.
  const { error: reauthError } = await supabase.auth.signInWithPassword({
    email: user.email,
    password: parsed.data.currentPassword,
  });
  if (reauthError)
    return fail('Your current password is not correct.', {
      currentPassword: 'Your current password is not correct.',
    });
  const { error } = await supabase.auth.updateUser({ password: parsed.data.newPassword });
  if (error)
    return fail(
      'Your password could not be changed. Check the requirements and try again.',
      undefined,
      error.code,
    );
  return ok();
}

/** Step 1 of an email change. Supabase sends codes to the current and the new address (secure email change). */
export async function requestEmailChangeAction(input: unknown): Promise<ActionResult> {
  const parsed = emailChangeSchema.safeParse(input);
  if (!parsed.success) return zodFail(parsed.error);
  const user = await signedInUser();
  if (!user || !user.email) return fail(NOT_SIGNED_IN);
  if (!(await rateLimit('email_change', user.id, 3, 3600)))
    return fail('Too many requests. Try again in an hour.');
  if (parsed.data.newEmail === user.email.toLowerCase())
    return fail('That is already your email address.', {
      newEmail: 'That is already your email address.',
    });

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ email: parsed.data.newEmail });
  if (error)
    return fail('We could not start the email change. Check the address and try again.', {
      newEmail: 'Check this address',
    });
  await setPending('email_change', parsed.data.newEmail);
  return ok();
}

const confirmEmailSchema = z.object({ currentCode: otpSchema, newCode: otpSchema });

/**
 * Step 2 of an email change: both six-digit codes are checked. Requires Supabase's "Secure email change" setting
 * (see docs/email-setup.md); the verify calls are not exercised against a live project in this build.
 */
export async function confirmEmailChangeAction(input: unknown): Promise<ActionResult> {
  const parsed = confirmEmailSchema.safeParse(input);
  if (!parsed.success) return zodFail(parsed.error);
  const user = await signedInUser();
  if (!user || !user.email) return fail(NOT_SIGNED_IN);
  const newEmail = await getPending('email_change');
  if (!newEmail) return fail('This email change has expired. Start again.');
  if (!(await rateLimit('email_confirm', user.id, 10, 900)))
    return fail('Too many attempts. Wait 15 minutes and try again.');

  const supabase = await createClient();
  const first = await supabase.auth.verifyOtp({
    email: user.email,
    token: parsed.data.currentCode,
    type: 'email_change',
  });
  if (first.error)
    return fail('The code sent to your current address is not correct or has expired.', {
      currentCode: 'Check the code',
    });
  const second = await supabase.auth.verifyOtp({
    email: newEmail,
    token: parsed.data.newCode,
    type: 'email_change',
  });
  if (second.error)
    return fail('The code sent to your new address is not correct or has expired.', {
      newCode: 'Check the code',
    });
  await clearPending('email_change');
  revalidatePath('/', 'layout');
  return ok();
}

export async function cancelEmailChangeAction(): Promise<ActionResult> {
  await clearPending('email_change');
  return ok();
}
