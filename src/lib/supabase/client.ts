import { createBrowserClient } from '@supabase/ssr';
import type { Database } from '@/types/database';
import { getPublicEnv } from '@/lib/env';

/** Browser client. Uses the publishable key only; every query is limited by RLS. */
export function createClient() {
  const env = getPublicEnv();
  return createBrowserClient<Database>(env.url, env.publishableKey);
}
