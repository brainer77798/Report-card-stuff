import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  RESEND_COOLDOWN_SECONDS,
  markCodeSent,
  resendCooldownKey,
} from '@/lib/auth/resend-cooldown';

describe('markCodeSent', () => {
  let store: Map<string, string>;

  beforeEach(() => {
    store = new Map();
    vi.stubGlobal('sessionStorage', {
      setItem: (key: string, value: string) => store.set(key, value),
      getItem: (key: string) => store.get(key) ?? null,
    });
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('starts the countdown from the moment the code is sent', () => {
    markCodeSent('signup');
    expect(Number(store.get(resendCooldownKey('signup')))).toBe(
      Date.now() + RESEND_COOLDOWN_SECONDS * 1000,
    );
  });

  it('keeps each kind of code under its own key', () => {
    markCodeSent('recovery');
    expect(store.has('gp_resend_recovery')).toBe(true);
    expect(store.has('gp_resend_signup')).toBe(false);
  });
});
