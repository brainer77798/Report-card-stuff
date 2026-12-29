import { createHash, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

function matchesBearerSecret(header: string, secret: string): boolean {
  const expected = createHash('sha256').update(`Bearer ${secret}`).digest();
  const actual = createHash('sha256').update(header).digest();
  return timingSafeEqual(actual, expected);
}

/**
 * Sends due planner reminders and deadline notices. Call it every few minutes from your scheduler with the
 * CRON_SECRET bearer token. Without the secret configured the endpoint refuses every request.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 32) {
    return NextResponse.json({ error: 'CRON_SECRET is not configured.' }, { status: 503 });
  }
  const header = request.headers.get('authorization') ?? '';
  if (!matchesBearerSecret(header, secret)) {
    return NextResponse.json({ error: 'Not authorized.' }, { status: 401 });
  }
  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'SUPABASE_SECRET_KEY is not configured.' }, { status: 503 });
  }
  const { data, error } = await admin.rpc('dispatch_due_reminders');
  if (error) {
    return NextResponse.json({ error: 'Reminders could not be dispatched.' }, { status: 500 });
  }
  return NextResponse.json(
    { dispatched: Number(data ?? 0) },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
