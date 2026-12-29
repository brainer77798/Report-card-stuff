import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { getPublicEnv, hasPublicEnv } from '@/lib/env';
import type { Database } from '@/types/database';

/** Routes reachable without a session. Everything else requires one (re-verified server-side in layouts). */
const PUBLIC_PATHS = [
  '/',
  '/login',
  '/signup',
  '/verify-email',
  '/forgot-password',
  '/verify-recovery',
  '/privacy',
  '/terms',
];
const PUBLIC_PREFIXES = ['/auth/', '/api/cron/', '/api/health', '/_next/', '/favicon'];
/** Pages a signed-in user has no reason to see. */
const GUEST_ONLY = ['/login', '/signup', '/verify-email', '/forgot-password', '/verify-recovery'];

export function isPublicPath(pathname: string) {
  return PUBLIC_PATHS.includes(pathname) || PUBLIC_PREFIXES.some((p) => pathname.startsWith(p));
}

/**
 * Refreshes the Supabase session on every request and applies coarse route protection.
 * This is a convenience/UX gate only: Server Components re-check with getUser() and the database enforces RLS.
 */
export async function updateSession(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname === '/api/health') return NextResponse.next({ request });
  if (!hasPublicEnv()) {
    return new NextResponse(
      'GradePilot is not configured: set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (see .env.example).',
      { status: 503 },
    );
  }
  let response = NextResponse.next({ request });
  const env = getPublicEnv();
  const supabase = createServerClient<Database>(env.url, env.publishableKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet, headers) => {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
        Object.entries(headers).forEach(([k, v]) => response.headers.set(k, v));
      },
    },
  });

  // getClaims() validates the JWT signature and refreshes expired tokens. Do not insert code between
  // createServerClient and this call.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);

  if (!signedIn && !isPublicPath(pathname)) {
    // API callers get a status they can act on. A redirect to the login page would be followed by fetch() and
    // handed back as if it were the requested file.
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        { error: 'Sign in to continue.' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } },
      );
    }
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.search = '';
    if (pathname !== '/dashboard') url.searchParams.set('next', pathname);
    const redirect = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }
  if (signedIn && GUEST_ONLY.includes(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = '/dashboard';
    url.search = '';
    const redirect = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }
  return response;
}
