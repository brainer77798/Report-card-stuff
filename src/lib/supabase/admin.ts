import 'server-only';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';
import { getPublicEnv, getServerEnv } from '@/lib/env';

/**
 * Privileged client (bypasses RLS). Server-only; used for rate limiting and the reminder cron route.
 * Account deletion is not implemented.
 * Returns null when SUPABASE_SECRET_KEY is not configured so callers can degrade gracefully.
 */
export function createAdminClient() {
  const { secretKey } = getServerEnv();
  if (!secretKey) return null;
  const env = getPublicEnv();
  return createSupabaseClient<Database>(env.url, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
