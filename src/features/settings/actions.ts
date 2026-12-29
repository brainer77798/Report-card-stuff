'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { fail, ok, zodFail, type ActionResult } from '@/lib/action';
import { getAuthUser } from '@/lib/auth/session';
import { clearPending, getPending, setPending } from '@/lib/auth/pending';
import { rateLimit } from '@/lib/auth/rate-limit';
import { callBackend } from '@/lib/backend/client';
import { parseBackendSession } from '@/lib/backend/contract';
import { adoptBackendSession } from '@/lib/backend/session';
import { AUTH_MESSAGES, classifyAuthError } from '@/features/auth/errors';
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
  if (error) {
    const kind = classifyAuthError(error);
    return fail(
      AUTH_MESSAGES[kind],
      kind === 'weak_password' || kind === 'same_password'
        ? { newPassword: AUTH_MESSAGES[kind] }
        : undefined,
      kind,
    );
  }
  await supabase.auth.signOut({ scope: 'others' });
  return ok();
}

/**
 * Step 1 of an email change. The PHP backend emails one code to the current address and one to the new address.
 * Supabase does not send them, so its SMTP settings are not used for this.
 */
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

  const result = await callBackend('/v1/auth/email-change/request', {
    currentEmail: user.email,
    newEmail: parsed.data.newEmail,
  });
  if (!result.ok) {
    if (result.kind === 'cooldown')
      return fail('Please wait 60 seconds between requests.', undefined, 'cooldown');
    if (result.kind === 'rate_limited' || result.kind === 'network' || result.kind === 'server')
      return fail(AUTH_MESSAGES[result.kind], undefined, result.kind);
    return fail(
      'We could not start the email change. Check the address and try again.',
      { newEmail: 'Check this address' },
      result.kind,
    );
  }
  await clearPending('email_change_current');
  await setPending('email_change', parsed.data.newEmail);
  return ok();
}

const confirmCurrentSchema = z.object({ currentCode: otpSchema });
const confirmNewSchema = z.object({ newCode: otpSchema });

/**
 * Step 1 of 2 for an email change. The PHP backend checks the code sent to the current address. When it passes,
 * the server remembers that for this new address, so a mistyped new code later does not use this one up.
 */
export async function confirmCurrentEmailCodeAction(input: unknown): Promise<ActionResult> {
  const parsed = confirmCurrentSchema.safeParse(input);
  if (!parsed.success) return zodFail(parsed.error);
  const user = await signedInUser();
  if (!user || !user.email) return fail(NOT_SIGNED_IN);
  const newEmail = await getPending('email_change');
  if (!newEmail) return fail('This email change has expired. Start again.');
  if (!(await rateLimit('email_confirm', user.id, 10, 900)))
    return fail('Too many attempts. Wait 15 minutes and try again.');

  const result = await callBackend('/v1/auth/email-change/confirm-current', {
    currentEmail: user.email,
    currentCode: parsed.data.currentCode,
  });
  if (!result.ok) {
    if (result.kind === 'invalid_current_code')
      return fail(
        'The code sent to your current address is not correct or has expired.',
        { currentCode: 'Check the code' },
        result.kind,
      );
    if (result.kind === 'rate_limited' || result.kind === 'network' || result.kind === 'server')
      return fail(AUTH_MESSAGES[result.kind], undefined, result.kind);
    return fail(AUTH_MESSAGES.unknown, undefined, result.kind);
  }
  await setPending('email_change_current', newEmail);
  return ok();
}

/**
 * Step 2 of 2 for an email change. It runs only after step 1 has passed for the same new address. The PHP backend
 * checks the code sent to the new address and completes the change, returning the session for that address.
 */
export async function confirmNewEmailCodeAction(input: unknown): Promise<ActionResult> {
  const parsed = confirmNewSchema.safeParse(input);
  if (!parsed.success) return zodFail(parsed.error);
  const user = await signedInUser();
  if (!user || !user.email) return fail(NOT_SIGNED_IN);
  const newEmail = await getPending('email_change');
  if (!newEmail) return fail('This email change has expired. Start again.');
  if ((await getPending('email_change_current')) !== newEmail)
    return fail('Enter the code sent to your current address first.');
  if (!(await rateLimit('email_confirm', user.id, 10, 900)))
    return fail('Too many attempts. Wait 15 minutes and try again.');

  const result = await callBackend('/v1/auth/email-change/confirm-new', {
    newEmail,
    newCode: parsed.data.newCode,
  });
  if (!result.ok) {
    if (result.kind === 'invalid_new_code')
      return fail(
        'The code sent to your new address is not correct or has expired.',
        { newCode: 'Check the code' },
        result.kind,
      );
    if (result.kind === 'rate_limited' || result.kind === 'network' || result.kind === 'server')
      return fail(AUTH_MESSAGES[result.kind], undefined, result.kind);
    return fail(AUTH_MESSAGES.unknown, undefined, result.kind);
  }
  const session = parseBackendSession(result.body);
  if (!session || !(await adoptBackendSession(session)))
    return fail(AUTH_MESSAGES.server, undefined, 'server');
  await clearPending('email_change');
  await clearPending('email_change_current');
  revalidatePath('/', 'layout');
  return ok();
}

export async function cancelEmailChangeAction(): Promise<ActionResult> {
  await clearPending('email_change');
  await clearPending('email_change_current');
  return ok();
}
