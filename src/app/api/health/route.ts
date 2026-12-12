import { NextResponse } from 'next/server';

/**
 * Liveness check for hosting platforms. It deliberately does not touch the database or any secret, so a
 * database outage does not restart the web process, and it reveals nothing about the deployment.
 */
export function GET() {
  return NextResponse.json({ status: 'ok' }, { headers: { 'Cache-Control': 'no-store' } });
}
