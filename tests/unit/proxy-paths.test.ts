import { describe, expect, it } from 'vitest';
import { isPublicPath } from '@/lib/supabase/proxy';

describe('public path rules', () => {
  it('keeps the health check and the reminder cron reachable without a session', () => {
    expect(isPublicPath('/api/health')).toBe(true);
    expect(isPublicPath('/api/cron/reminders')).toBe(true);
  });

  it('keeps protected pages and API routes behind sign-in', () => {
    expect(isPublicPath('/dashboard')).toBe(false);
    expect(isPublicPath('/gradebook')).toBe(false);
    expect(isPublicPath('/api/reports')).toBe(false);
    expect(isPublicPath('/api/account/export')).toBe(false);
  });

  it('keeps the sign-in and legal pages public', () => {
    expect(isPublicPath('/login')).toBe(true);
    expect(isPublicPath('/privacy')).toBe(true);
    expect(isPublicPath('/terms')).toBe(true);
  });
});
