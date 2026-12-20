import 'server-only';
import { createClient } from '@/lib/supabase/server';
import type { BackendSession } from './contract';

/**
 * Stores tokens the PHP backend has verified as this request's Supabase session cookies. Returns false when
 * Supabase refuses them. The tokens never reach the browser as values.
 */
export async function adoptBackendSession(session: BackendSession): Promise<boolean> {
  const supabase = await createClient();
  const { error } = await supabase.auth.setSession({
    access_token: session.accessToken,
    refresh_token: session.refreshToken,
  });
  return !error;
}
