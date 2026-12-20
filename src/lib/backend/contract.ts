/**
 * The contract between the Next.js app and the PHP auth backend (backend-php/). It has no server-only imports,
 * so the unit tests can exercise it directly.
 */

/** Error kinds the backend returns as `{ "error": kind }`. Each one maps to a fixed user-facing sentence. */
export const BACKEND_ERROR_KINDS = [
  'network',
  'server',
  'email_send_failed',
  'rate_limited',
  'cooldown',
  'invalid_code',
  'weak_password',
  'invalid_input',
  'email_taken',
  'invalid_current_code',
  'invalid_new_code',
] as const;

export type BackendErrorKind = (typeof BACKEND_ERROR_KINDS)[number];

/** Tokens for the Supabase session. Stored in the usual httpOnly cookies, never sent to the browser as values. */
export interface BackendSession {
  accessToken: string;
  refreshToken: string;
}

export type BackendResult = { ok: true; body: unknown } | { ok: false; kind: BackendErrorKind };

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Turns a failed answer into an error kind. A kind the backend names is used as it is. Otherwise the status
 * decides, and anything unexplained counts as a server problem, so no raw detail is ever shown.
 */
export function backendErrorKind(status: number, body: unknown): BackendErrorKind {
  const named = asRecord(body)?.error;
  if (typeof named === 'string' && (BACKEND_ERROR_KINDS as readonly string[]).includes(named)) {
    return named as BackendErrorKind;
  }
  if (status === 429) return 'rate_limited';
  if (status === 503) return 'network';
  return 'server';
}

/** Reads the session from a successful verify answer. Returns null when the tokens are missing or malformed. */
export function parseBackendSession(body: unknown): BackendSession | null {
  const session = asRecord(asRecord(body)?.session);
  const accessToken = session?.access_token;
  const refreshToken = session?.refresh_token;
  if (typeof accessToken !== 'string' || accessToken === '') return null;
  if (typeof refreshToken !== 'string' || refreshToken === '') return null;
  return { accessToken, refreshToken };
}
