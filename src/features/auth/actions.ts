'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { getSiteUrl } from '@/lib/env';
import { fail, ok, zodFail, type ActionResult } from '@/lib/action';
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

/** 1. Register. Supabase creates the account and sends the confirmation email (via Resend SMTP) containing {{ .Token }}. */
export async function signUpAction(
  input: unknown,
  captchaToken?: string,
): Promise<ActionResult<{ email: string }>> {
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) return zodFail(parsed.error);
  const { email, password, fullName, accountType } = parsed.data;
  if (await limited('signup', email, 10, 4, 3600))
    return fail(AUTH_MESSAGES.rate_limited, undefined, 'rate_limited');

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { full_name: fullName, signup_intent: accountType },
      emailRedirectTo: `${getSiteUrl()}/auth/callback?next=/onboarding`,
      captchaToken: captcha.parse(captchaToken),
    },
  });

  if (error) {
    const kind = classifyAuthError(error);
    // An "already registered" response must look identical to success so the form cannot be used to probe for accounts.
    if (error.code === 'user_already_exists' || error.code === 'email_exists') {
      await setPending('signup', email);
      return ok({ email });
    }
    return fail(
      AUTH_MESSAGES[kind],
      kind === 'weak_password' ? { password: AUTH_MESSAGES.weak_password } : undefined,
      kind,
    );
  }

  // Safety net: if the project has "Confirm email" turned OFF, Supabase returns a live session immediately.
  // We refuse to let an unverified-by-us account in; the owner must enable confirmation (docs/email-setup.md).
  if (data.session) {
    await supabase.auth.signOut();
    console.error(
      'Supabase "Confirm email" is disabled: sign-up returned a session. Enable it in Authentication → Providers → Email.',
    );
    return fail(
      'Email confirmation is not enabled for this project, so sign-up has been blocked. Please contact support.',
      undefined,
      'misconfigured',
    );
  }

  await setPending('signup', email);
  return ok({ email });
}

/** 2. Verify the six-digit signup code with Supabase (type "signup" matches the {{ .Token }} confirmation email). */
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

  const supabase = await createClient();
  const { data, error } = await supabase.auth.verifyOtp({
    email,
    token: parsed.data.token,
    type: 'signup',
  });
  if (error || !data.session) {
    const kind = error ? classifyAuthError(error) : 'invalid_code';
    return fail(AUTH_MESSAGES[kind], undefined, kind);
  }
  await clearPending('signup');
  return ok({ redirectTo: '/onboarding' });
}

/** 3. Ask Supabase to send a fresh signup code. A server-side cooldown backs the UI countdown. */
export async function resendSignupAction(
  captchaToken?: string,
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

  const supabase = await createClient();
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email,
    options: {
      emailRedirectTo: `${getSiteUrl()}/auth/callback?next=/onboarding`,
      captchaToken: captcha.parse(captchaToken),
    },
  });
  if (error) {
    const kind = classifyAuthError(error);
    return fail(AUTH_MESSAGES[kind], undefined, kind);
  }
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
  const needsOnboarding = !profile.onboarding_completed_at && !profile.is_platform_admin;
  return ok({ redirectTo: needsOnboarding ? '/onboarding' : safeNext(next) });
}

export async function signOutAction() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect('/login');
}

/** Password recovery step 1: Supabase emails a six-digit recovery code. The response never reveals whether the account exists. */
export async function forgotPasswordAction(
  input: unknown,
  captchaToken?: string,
): Promise<ActionResult<{ email: string }>> {
  const parsed = forgotPasswordSchema.safeParse(input);
  if (!parsed.success) return zodFail(parsed.error);
  const { email } = parsed.data;
  if (await limited('recovery', email, 10, 4, 3600))
    return fail(AUTH_MESSAGES.rate_limited, undefined, 'rate_limited');

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    captchaToken: captcha.parse(captchaToken),
  });
  if (error) {
    const kind = classifyAuthError(error);
    // Only failures that do not depend on whether the account exists are surfaced.
    if (kind === 'captcha' || kind === 'network') return fail(AUTH_MESSAGES[kind], undefined, kind);
    console.error('resetPasswordForEmail failed:', error.code ?? error.status);
  }
  await setPending('recovery', email);
  return ok({ email });
}

export async function resendRecoveryAction(
  captchaToken?: string,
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
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    captchaToken: captcha.parse(captchaToken),
  });
  if (error) {
    const kind = classifyAuthError(error);
    if (kind === 'captcha' || kind === 'network') return fail(AUTH_MESSAGES[kind], undefined, kind);
  }
  return ok({ cooldown: RESEND_COOLDOWN_SECONDS });
}

/** Password recovery step 2: verify the recovery code ("recovery" OTP type). This starts a short recovery session. */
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

  const supabase = await createClient();
  const { data, error } = await supabase.auth.verifyOtp({
    email,
    token: parsed.data.token,
    type: 'recovery',
  });
  if (error || !data.session) {
    const kind = error ? classifyAuthError(error) : 'invalid_code';
    return fail(AUTH_MESSAGES[kind], undefined, kind);
  }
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
