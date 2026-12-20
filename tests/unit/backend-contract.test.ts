import { describe, expect, it } from 'vitest';
import { backendErrorKind, parseBackendSession } from '@/lib/backend/contract';

describe('backendErrorKind', () => {
  it('uses the kind the backend names', () => {
    expect(backendErrorKind(422, { error: 'invalid_code' })).toBe('invalid_code');
    expect(backendErrorKind(429, { error: 'cooldown' })).toBe('cooldown');
    expect(backendErrorKind(502, { error: 'email_send_failed' })).toBe('email_send_failed');
  });

  it('knows the email change kinds', () => {
    expect(backendErrorKind(422, { error: 'email_taken' })).toBe('email_taken');
    expect(backendErrorKind(422, { error: 'invalid_current_code' })).toBe('invalid_current_code');
    expect(backendErrorKind(422, { error: 'invalid_new_code' })).toBe('invalid_new_code');
  });

  it('ignores a kind it does not know and falls back to the status', () => {
    expect(backendErrorKind(429, { error: 'something_new' })).toBe('rate_limited');
    expect(backendErrorKind(503, { error: 'something_new' })).toBe('network');
    expect(backendErrorKind(500, { error: 'something_new' })).toBe('server');
  });

  it('treats an empty or non-object body as a server problem', () => {
    expect(backendErrorKind(500, null)).toBe('server');
    expect(backendErrorKind(502, 'not json')).toBe('server');
    expect(backendErrorKind(422, [])).toBe('server');
  });

  it('never returns the upstream text, only a fixed kind', () => {
    expect(backendErrorKind(500, { error: 'internal secret detail', msg: 'secret' })).toBe(
      'server',
    );
  });
});

describe('parseBackendSession', () => {
  it('returns the tokens from a verify answer', () => {
    expect(
      parseBackendSession({
        ok: true,
        session: { access_token: 'access-abc', refresh_token: 'refresh-xyz', expires_in: 3600 },
      }),
    ).toEqual({ accessToken: 'access-abc', refreshToken: 'refresh-xyz' });
  });

  it('returns null when a token is missing, empty or not a string', () => {
    expect(parseBackendSession({ session: { access_token: 'a' } })).toBeNull();
    expect(parseBackendSession({ session: { access_token: '', refresh_token: 'r' } })).toBeNull();
    expect(parseBackendSession({ session: { access_token: 'a', refresh_token: 5 } })).toBeNull();
    expect(parseBackendSession({ ok: true })).toBeNull();
    expect(parseBackendSession(null)).toBeNull();
  });
});
