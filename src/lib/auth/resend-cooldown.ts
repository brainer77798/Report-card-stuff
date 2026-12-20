/** Seconds before a code can be asked for again. The server enforces its own limit per address as well. */
export const RESEND_COOLDOWN_SECONDS = 60;

export type CodeKind = 'signup' | 'recovery';

/** The key under which this tab keeps the code page's countdown. */
export function resendCooldownKey(kind: CodeKind): string {
  return `gp_resend_${kind}`;
}

/**
 * Call right after a code has been sent. The code page then counts down from the send time. Without this, a
 * marker left by an earlier sign-up in the same tab made the countdown look finished, so Resend was offered at once.
 */
export function markCodeSent(kind: CodeKind): void {
  sessionStorage.setItem(
    resendCooldownKey(kind),
    String(Date.now() + RESEND_COOLDOWN_SECONDS * 1000),
  );
}
