import 'server-only';
import { createHash } from 'node:crypto';
import { headers } from 'next/headers';
import { createAdminClient } from '@/lib/supabase/admin';

const memory = new Map<string, { count: number; resetAt: number }>();
let warned = false;

export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip') || 'unknown';
}

/** Hash identifiers so the rate_limits table never stores raw emails or IPs. */
export function bucket(...parts: string[]) {
  return createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 40);
}

/**
 * Fixed-window limiter. Uses the database (shared across serverless instances) when SUPABASE_SECRET_KEY is
 * configured, otherwise an in-process fallback that is only best-effort. Supabase Auth enforces its own
 * independent limits regardless.
 * Returns true when the action may proceed.
 */
export async function rateLimit(
  name: string,
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
  const fullKey = `${name}:${key}`;
  const admin = createAdminClient();
  if (admin) {
    const { data, error } = await admin.rpc('check_rate_limit', {
      p_key: fullKey,
      p_limit: limit,
      p_window_seconds: windowSeconds,
    });
    if (!error && typeof data === 'boolean') return data;
    console.error('rate limit RPC failed; falling back to memory');
  } else if (!warned) {
    warned = true;
    console.warn('SUPABASE_SECRET_KEY not set: using in-memory rate limiting (best effort only).');
  }
  const now = Date.now();
  if (memory.size >= 1000) {
    for (const [k, v] of memory) {
      if (v.resetAt < now) memory.delete(k);
    }
    if (memory.size >= 5000) {
      const oldest = memory.keys().next().value;
      if (oldest !== undefined) memory.delete(oldest);
    }
  }
  const entry = memory.get(fullKey);
  if (!entry || entry.resetAt < now) {
    memory.set(fullKey, { count: 1, resetAt: now + windowSeconds * 1000 });
    return true;
  }
  entry.count += 1;
  return entry.count <= limit;
}
