import { z } from 'zod';

const publicSchema = z.object({
  url: z.url({ error: 'NEXT_PUBLIC_SUPABASE_URL must be a valid URL' }),
  publishableKey: z.string().min(10, 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is missing'),
  siteUrl: z.url().optional(),
  turnstileSiteKey: z.string().optional(),
});

export type PublicEnv = z.infer<typeof publicSchema>;

/**
 * NEXT_PUBLIC_* variables must be referenced literally so Next.js can inline them in the browser bundle.
 * Validation is lazy (call-time) so `next build` works without secrets.
 */
export function getPublicEnv(): PublicEnv {
  const parsed = publicSchema.safeParse({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    siteUrl: process.env.NEXT_PUBLIC_SITE_URL || undefined,
    turnstileSiteKey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || undefined,
  });
  if (!parsed.success) {
    throw new EnvError(
      `Invalid Supabase configuration: ${parsed.error.issues.map((i) => i.message).join('; ')}. Copy .env.example to .env.local and fill it in.`,
    );
  }
  return parsed.data;
}

export function hasPublicEnv(): boolean {
  return publicSchema.safeParse({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  }).success;
}

export class EnvError extends Error {
  override name = 'EnvError';
}

/** Server-only values. Importing this from a client component fails the build via `server-only`. */
export function getServerEnv() {
  return {
    secretKey: process.env.SUPABASE_SECRET_KEY || undefined,
    cronSecret: process.env.CRON_SECRET || undefined,
    /** Where the PHP auth backend (backend-php/) listens. Local development default. */
    backendUrl: (process.env.BACKEND_URL || 'http://127.0.0.1:8080').replace(/\/$/, ''),
    /** Must match BACKEND_SHARED_SECRET in .env.local, which the PHP backend reads too. */
    backendSharedSecret: process.env.BACKEND_SHARED_SECRET || undefined,
  };
}

export function getSiteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '');
}

/**
 * Origin used when constructing server-side redirects inside route handlers.
 * In production behind a reverse proxy, `request.url` can reflect an internal bind address,
 * so prefer NEXT_PUBLIC_SITE_URL when configured.
 */
export function getRedirectOrigin(requestUrl: string): string {
  if (process.env.NODE_ENV === 'production' && process.env.NEXT_PUBLIC_SITE_URL) {
    return getSiteUrl();
  }
  return new URL(requestUrl).origin;
}
