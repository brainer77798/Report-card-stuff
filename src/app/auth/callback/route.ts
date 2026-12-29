import { NextResponse, type NextRequest } from 'next/server';
import type { EmailOtpType } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { safeNext } from '@/lib/auth/safe-redirect';
import { markRecoveryVerified } from '@/lib/auth/pending';
import { getRedirectOrigin } from '@/lib/env';

const LINK_TYPES: EmailOtpType[] = [
  'signup',
  'email',
  'recovery',
  'email_change',
  'invite',
  'magiclink',
];

/**
 * Handles email links (PKCE `code` or `token_hash`), for projects/templates that include a link in addition
 * to the six-digit code. `next` is restricted to same-origin paths. OTP codes never pass through here.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const origin = getRedirectOrigin(request.url);
  const next = safeNext(searchParams.get('next'), '/dashboard');
  const code = searchParams.get('code');
  const tokenHash = searchParams.get('token_hash');
  const type = searchParams.get('type') as EmailOtpType | null;
  const supabase = await createClient();

  let error: unknown = new Error('missing parameters');
  if (code) ({ error } = await supabase.auth.exchangeCodeForSession(code));
  else if (tokenHash && type && LINK_TYPES.includes(type)) {
    ({ error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash }));
    if (!error && type === 'recovery') {
      await markRecoveryVerified();
      return NextResponse.redirect(`${origin}/reset-password`);
    }
  }
  if (error) return NextResponse.redirect(`${origin}/login?error=link_invalid`);
  return NextResponse.redirect(`${origin}${next}`);
}
