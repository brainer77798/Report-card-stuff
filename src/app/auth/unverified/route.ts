import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { setPending } from '@/lib/auth/pending';
import { getRedirectOrigin } from '@/lib/env';

/** A session exists but the account is not email-verified: send the user to the verification screen. */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (data.user?.email) await setPending('signup', data.user.email);
  await supabase.auth.signOut();
  return NextResponse.redirect(`${getRedirectOrigin(request.url)}/verify-email`);
}
