import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getRedirectOrigin } from '@/lib/env';

/** Signed-in but the database reveals no active profile (suspended/removed). End the session. */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  await supabase.auth.signOut();
  return NextResponse.redirect(`${getRedirectOrigin(request.url)}/login?error=unavailable`);
}
