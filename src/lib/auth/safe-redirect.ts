/**
 * Returns `next` only if it is a same-origin, path-only URL; otherwise `fallback`.
 * Blocks protocol-relative (//evil), backslash tricks (/\evil), absolute URLs, and control characters.
 */
export function safeNext(next: string | null | undefined, fallback = '/dashboard'): string {
  if (!next) return fallback;
  let decoded = next;
  try {
    decoded = decodeURIComponent(next);
  } catch {
    return fallback;
  }
  if (!next.startsWith('/') || next.startsWith('//') || decoded.startsWith('//')) return fallback;
  if (/[\\\u0000-\u001f\u007f]/.test(decoded)) return fallback;
  if (/^\/+[a-z][a-z0-9+.-]*:/i.test(decoded)) return fallback;
  if (decoded.startsWith('/auth/') || decoded.startsWith('/api/')) return fallback;
  return next;
}
