import type { AuthError } from '@supabase/supabase-js';

export type AuthFailureKind =
  | 'network'
  | 'rate_limited'
  | 'invalid_code'
  | 'invalid_credentials'
  | 'unconfirmed'
  | 'captcha'
  | 'weak_password'
  | 'same_password'
  | 'signup_disabled'
  | 'unknown';

/** Classifies a Supabase Auth error without leaking provider details to the UI or logs. */
export function classifyAuthError(
  error: Pick<AuthError, 'code' | 'status' | 'name' | 'message'>,
): AuthFailureKind {
  const code = error.code ?? '';
  const message = (error.message ?? '').toLowerCase();
  if (
    error.name === 'AuthRetryableFetchError' ||
    error.status === 0 ||
    /fetch failed|network|timeout/.test(message)
  )
    return 'network';
  if (
    ['over_email_send_rate_limit', 'over_request_rate_limit', 'over_sms_send_rate_limit'].includes(
      code,
    ) ||
    error.status === 429
  )
    return 'rate_limited';
  if (
    ['otp_expired', 'otp_disabled'].includes(code) ||
    /token has expired or is invalid|invalid.*(token|otp)|expired/.test(message)
  )
    return 'invalid_code';
  if (code === 'invalid_credentials' || /invalid login credentials/.test(message))
    return 'invalid_credentials';
  if (code === 'email_not_confirmed' || /email not confirmed/.test(message)) return 'unconfirmed';
  if (code === 'captcha_failed' || /captcha/.test(message)) return 'captcha';
  if (code === 'weak_password') return 'weak_password';
  if (code === 'same_password') return 'same_password';
  if (code === 'signup_disabled' || code === 'email_provider_disabled') return 'signup_disabled';
  return 'unknown';
}

export const AUTH_MESSAGES: Record<AuthFailureKind, string> = {
  network: 'We could not reach the authentication service. Check your connection and try again.',
  rate_limited: 'Too many attempts. Please wait a few minutes before trying again.',
  invalid_code:
    'That code is incorrect or has expired. Check the latest email, or request a new code.',
  invalid_credentials: 'Incorrect email or password.',
  unconfirmed: 'Please verify your email address to continue.',
  captcha: 'The security check failed. Please complete it again.',
  weak_password: 'That password is too weak. Choose a longer, less common password.',
  same_password: 'Choose a password you have not used before.',
  signup_disabled: 'Sign-ups are currently unavailable. Please contact support.',
  unknown: 'Something went wrong. Please try again.',
};
