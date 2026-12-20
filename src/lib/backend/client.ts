import 'server-only';
import { getServerEnv } from '@/lib/env';
import { backendErrorKind, type BackendResult } from './contract';

const TIMEOUT_MS = 20_000;
let warnedNoSecret = false;

/**
 * POSTs JSON to the PHP auth backend. Only server actions call this. The shared secret is read on the server and
 * sent as a header, so the browser never sees it. The caller checks the body, which is returned unparsed.
 */
export async function callBackend(
  path: string,
  body: Record<string, unknown>,
): Promise<BackendResult> {
  const { backendUrl, backendSharedSecret } = getServerEnv();
  if (!backendSharedSecret) {
    if (!warnedNoSecret) {
      warnedNoSecret = true;
      console.error(
        'BACKEND_SHARED_SECRET is not set in .env.local, so the auth backend cannot be used.',
      );
    }
    return { ok: false, kind: 'server' };
  }

  let response: Response;
  try {
    response = await fetch(`${backendUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Backend-Key': backendSharedSecret,
      },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    // Log the path only. The error text can include addresses, so it is not logged.
    console.error(`auth backend did not answer: ${path}`);
    return { ok: false, kind: 'network' };
  }

  const payload: unknown = await response.json().catch(() => null);
  if (response.ok) return { ok: true, body: payload };
  return { ok: false, kind: backendErrorKind(response.status, payload) };
}
