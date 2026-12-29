'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { fail, ok, zodFail, type ActionResult } from '@/lib/action';
import { callBackend } from '@/lib/backend/client';
import { parseBackendSession, type BackendErrorKind } from '@/lib/backend/contract';
import { adoptBackendSession } from '@/lib/backend/session';
import { bucket, clientIp, rateLimit } from '@/lib/auth/rate-limit';
import {
  clearPending,
  clearRecoveryVerified,
  getPending,
  isRecoveryVerified,
  markRecoveryVerified,
  setPending,
} from '@/lib/auth/pending';
import { safeNext } from '@/lib/auth/safe-redirect';
import { otpSchema } from '@/lib/validations/common';
import {
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
  signUpSchema,
} from '@/lib/validations/auth';
import { AUTH_MESSAGES, classifyAuthError } from './errors';

const captcha = z.string().optional();
const RESEND_COOLDOWN_SECONDS = 60;

async function limited(
  name: string,
  email: string | null,
  perIp: number,
  perEmail: number,
  windowSeconds: number,
) {
  const ip = await clientIp();
  if (!(await rateLimit(`${name}:ip`, bucket(ip), perIp, windowSeconds))) return true;
  if (email && !(await rateLimit(`${name}:email`, bucket(email), perEmail, windowSeconds)))
    return true;
  return false;
}

/**
 * Sign-up, verification, resend and password-recovery codes come from the PHP backend (backend-php/), which
 * creates each code through Supabase's admin API and sends it through Resend. Supabase still owns the accounts
 * and the sessions. Login and the password update stay on Supabase directly.
 */

/** Turns a failed backend call into the same sentence the user has always seen for that failure. */
function backendFail(kind: BackendErrorKind) {
  if (kind === 'cooldown')
    return fail(
      `Please wait ${RESEND_COOLDOWN_SECONDS} seconds between requests.`,
      undefined,
      'cooldown',
    );
  if (kind === 'invalid_input' || kind === 'email_taken')
    return fail(AUTH_MESSAGES.unknown, undefined, 'unknown');
  // Email change codes do not reach the sign-in and recovery flows, but map them to the nearest sentence anyway.
  if (kind === 'invalid_current_code' || kind === 'invalid_new_code')
    return fail(AUTH_MESSAGES.invalid_code, undefined, 'invalid_code');
  return fail(
    AUTH_MESSAGES[kind],
    kind === 'weak_password' ? { password: AUTH_MESSAGES.weak_password } : undefined,
    kind,
  );
}

/** 1. Register. The backend creates the account and emails the six-digit code. */
export async function signUpAction(
  input: unknown,
  // Turnstile is not checked on this path yet. It is off in this project (see docs/email-setup.md).
  _captchaToken?: string,
): Promise<ActionResult<{ email: string }>> {
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) return zodFail(parsed.error);
  const { email, password, fullName, accountType } = parsed.data;
  if (await limited('signup', email, 10, 4, 3600))
    return fail(AUTH_MESSAGES.rate_limited, undefined, 'rate_limited');

  // An address that already has an account gets the same answer, so the form cannot be used to find accounts.
  const result = await callBackend('/v1/auth/sign-up', { email, password, fullName, accountType });
  if (!result.ok) return backendFail(result.kind);

  await setPending('signup', email);
  return ok({ email });
}

/** 2. Verify the six-digit signup code. The backend checks it and returns the session, which is stored here. */
export async function verifySignupAction(
  input: unknown,
): Promise<ActionResult<{ redirectTo: string }>> {
  const parsed = z.object({ token: otpSchema }).safeParse(input);
  if (!parsed.success) return zodFail(parsed.error);
  const email = await getPending('signup');
  if (!email)
    return fail(
      'Your verification session expired. Sign in to request a new code, or sign up again.',
      undefined,
      'no_pending',
    );
  if (await limited('otp', email, 30, 8, 900))
    return fail(AUTH_MESSAGES.rate_limited, undefined, 'rate_limited');

  const result = await callBackend('/v1/auth/sign-up/verify', { email, token: parsed.data.token });
  if (!result.ok) return backendFail(result.kind);
  const session = parseBackendSession(result.body);
  if (!session || !(await adoptBackendSession(session)))
    return fail(AUTH_MESSAGES.server, undefined, 'server');

  await clearPending('signup');
  return ok({ redirectTo: '/onboarding' });
}

/** 3. Send a fresh signup code. A server-side cooldown backs the UI countdown. */
export async function resendSignupAction(
  _captchaToken?: string,
): Promise<ActionResult<{ cooldown: number }>> {
  const email = await getPending('signup');
  if (!email)
    return fail(
      'Your verification session expired. Please sign up or sign in again.',
      undefined,
      'no_pending',
    );
  if (!(await rateLimit('resend:cooldown', bucket(email), 1, RESEND_COOLDOWN_SECONDS))) {
    return fail(
      `Please wait ${RESEND_COOLDOWN_SECONDS} seconds between requests.`,
      undefined,
      'cooldown',
    );
  }
  if (await limited('resend', email, 20, 6, 3600))
    return fail(AUTH_MESSAGES.rate_limited, undefined, 'rate_limited');

  const result = await callBackend('/v1/auth/sign-up/resend', { email });
  if (!result.ok) return backendFail(result.kind);
  return ok({ cooldown: RESEND_COOLDOWN_SECONDS });
}

export async function loginAction(
  input: unknown,
  next?: string,
  captchaToken?: string,
): Promise<ActionResult<{ redirectTo: string }>> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return zodFail(parsed.error);
  const { email, password } = parsed.data;
  if (await limited('login', email, 30, 10, 600))
    return fail(AUTH_MESSAGES.rate_limited, undefined, 'rate_limited');

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
    options: { captchaToken: captcha.parse(captchaToken) },
  });
  if (error) {
    const kind = classifyAuthError(error);
    if (kind === 'unconfirmed') {
      await setPending('signup', email);
      return fail(AUTH_MESSAGES.unconfirmed, undefined, 'unconfirmed');
    }
    return fail(AUTH_MESSAGES[kind], undefined, kind);
  }

  // The database only reveals a profile to verified, active accounts. No profile ⇒ no access.
  const { data: profile } = await supabase
    .from('profiles')
    .select('onboarding_completed_at, is_platform_admin')
    .eq('id', data.user.id)
    .maybeSingle();
  if (!profile) {
    await supabase.auth.signOut();
    return fail(
      'This account is not active. Verify your email or contact support.',
      undefined,
      'unavailable',
    );
  }
  await clearRecoveryVerified();
  const needsOnboarding = !profile.onboarding_completed_at && !profile.is_platform_admin;
  return ok({ redirectTo: needsOnboarding ? '/onboarding' : safeNext(next) });
}

export async function signOutAction() {
  const supabase = await createClient();
  await clearRecoveryVerified();
  await supabase.auth.signOut();
  redirect('/login');
}

/**
 * Password recovery step 1: the backend emails a six-digit reset code. The response never reveals whether the
 * account exists, so a send failure for an unknown address is not shown.
 */
export async function forgotPasswordAction(
  input: unknown,
  _captchaToken?: string,
): Promise<ActionResult<{ email: string }>> {
  const parsed = forgotPasswordSchema.safeParse(input);
  if (!parsed.success) return zodFail(parsed.error);
  const { email } = parsed.data;
  if (await limited('recovery', email, 10, 4, 3600))
    return fail(AUTH_MESSAGES.rate_limited, undefined, 'rate_limited');

  const result = await callBackend('/v1/auth/recovery', { email });
  if (!result.ok) {
    // Only failures that do not depend on the address are shown. Anything else is logged and hidden.
    if (result.kind === 'network' || result.kind === 'server') return backendFail(result.kind);
    console.error('password recovery request was not sent:', result.kind);
  }
  await setPending('recovery', email);
  return ok({ email });
}

export async function resendRecoveryAction(
  _captchaToken?: string,
): Promise<ActionResult<{ cooldown: number }>> {
  const email = await getPending('recovery');
  if (!email)
    return fail(
      'Your recovery session expired. Start again from "Forgot password".',
      undefined,
      'no_pending',
    );
  if (!(await rateLimit('recovery:cooldown', bucket(email), 1, RESEND_COOLDOWN_SECONDS))) {
    return fail(
      `Please wait ${RESEND_COOLDOWN_SECONDS} seconds between requests.`,
      undefined,
      'cooldown',
    );
  }
  if (await limited('recovery', email, 10, 4, 3600))
    return fail(AUTH_MESSAGES.rate_limited, undefined, 'rate_limited');

  const result = await callBackend('/v1/auth/recovery', { email });
  if (!result.ok && (result.kind === 'network' || result.kind === 'server'))
    return backendFail(result.kind);
  return ok({ cooldown: RESEND_COOLDOWN_SECONDS });
}

/** Password recovery step 2: verify the reset code. On success the verified session is stored for step 3. */
export async function verifyRecoveryAction(
  input: unknown,
): Promise<ActionResult<{ redirectTo: string }>> {
  const parsed = z.object({ token: otpSchema }).safeParse(input);
  if (!parsed.success) return zodFail(parsed.error);
  const email = await getPending('recovery');
  if (!email)
    return fail(
      'Your recovery session expired. Start again from "Forgot password".',
      undefined,
      'no_pending',
    );
  if (await limited('otp-recovery', email, 30, 8, 900))
    return fail(AUTH_MESSAGES.rate_limited, undefined, 'rate_limited');

  const result = await callBackend('/v1/auth/recovery/verify', { email, token: parsed.data.token });
  if (!result.ok) return backendFail(result.kind);
  const session = parseBackendSession(result.body);
  if (!session || !(await adoptBackendSession(session)))
    return fail(AUTH_MESSAGES.server, undefined, 'server');

  await clearPending('recovery');
  await markRecoveryVerified();
  return ok({ redirectTo: '/reset-password' });
}

/** Password recovery step 3: set the new password. Only possible right after a successful recovery-code verification. */
export async function resetPasswordAction(
  input: unknown,
): Promise<ActionResult<{ redirectTo: string }>> {
  const parsed = resetPasswordSchema.safeParse(input);
  if (!parsed.success) return zodFail(parsed.error);
  if (!(await isRecoveryVerified()))
    return fail(
      'Your recovery session expired. Request a new code to reset your password.',
      undefined,
      'no_recovery',
    );

  const supabase = await createClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user)
    return fail(
      'Your recovery session expired. Request a new code to reset your password.',
      undefined,
      'no_recovery',
    );

  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    const kind = classifyAuthError(error);
    return fail(
      AUTH_MESSAGES[kind],
      kind === 'weak_password' || kind === 'same_password'
        ? { password: AUTH_MESSAGES[kind] }
        : undefined,
      kind,
    );
  }
  await clearRecoveryVerified();
  // End every session (including any an attacker may hold) so the user signs in fresh with the new password.
  await supabase.auth.signOut({ scope: 'global' });
  return ok({ redirectTo: '/login?reset=success' });
}
