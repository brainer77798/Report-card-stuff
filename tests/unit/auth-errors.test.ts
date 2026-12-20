import { describe, expect, it } from 'vitest';
import { AUTH_MESSAGES, classifyAuthError } from '@/features/auth/errors';

type AuthErrorInput = Parameters<typeof classifyAuthError>[0];

/** Builds the shape classifyAuthError receives; `code` is absent on most server-side errors. */
function authError(input: Pick<AuthErrorInput, 'name' | 'message' | 'status'> & { code?: string }) {
  return { code: undefined, ...input } as AuthErrorInput;
}

describe('classifyAuthError', () => {
  it('reports a failed email send as an email problem, not a connection problem', () => {
    // Supabase returns HTTP 500 when the SMTP provider rejects the recipient.
    expect(
      classifyAuthError(
        authError({
          name: 'AuthRetryableFetchError',
          status: 500,
          message: 'Error sending confirmation email',
        }),
      ),
    ).toBe('email_send_failed');
    expect(
      classifyAuthError(
        authError({
          name: 'AuthRetryableFetchError',
          status: 500,
          message: 'Error sending magic link email',
        }),
      ),
    ).toBe('email_send_failed');
  });

  it('reports other server errors as a service problem', () => {
    expect(
      classifyAuthError(
        authError({ name: 'AuthRetryableFetchError', status: 503, message: 'Service Unavailable' }),
      ),
    ).toBe('server');
    expect(
      classifyAuthError(
        authError({
          name: 'AuthRetryableFetchError',
          status: 500,
          message: 'Database error saving new user',
        }),
      ),
    ).toBe('server');
  });

  it('keeps real connection failures as network errors', () => {
    expect(
      classifyAuthError(
        authError({ name: 'AuthRetryableFetchError', status: 0, message: 'fetch failed' }),
      ),
    ).toBe('network');
    expect(
      classifyAuthError(
        authError({ name: 'AuthRetryableFetchError', status: undefined, message: 'timeout' }),
      ),
    ).toBe('network');
  });

  it('keeps the existing client-side classifications', () => {
    expect(
      classifyAuthError(
        authError({
          name: 'AuthApiError',
          status: 429,
          code: 'over_email_send_rate_limit',
          message: 'Email rate limit exceeded',
        }),
      ),
    ).toBe('rate_limited');
    expect(
      classifyAuthError(
        authError({
          name: 'AuthApiError',
          status: 400,
          code: 'invalid_credentials',
          message: 'Invalid login credentials',
        }),
      ),
    ).toBe('invalid_credentials');
    expect(
      classifyAuthError(
        authError({
          name: 'AuthApiError',
          status: 403,
          code: 'otp_expired',
          message: 'Token has expired or is invalid',
        }),
      ),
    ).toBe('invalid_code');
  });

  it('has a user-facing message for every new kind', () => {
    expect(AUTH_MESSAGES.email_send_failed).toMatch(/couldn't send the email/);
    expect(AUTH_MESSAGES.server).toMatch(/had a problem/);
    expect(AUTH_MESSAGES.network).toMatch(/could not reach/);
  });
});
