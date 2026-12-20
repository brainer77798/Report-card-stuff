import 'server-only';
import { cookies } from 'next/headers';

/**
 * The email awaiting verification is kept in a short-lived httpOnly cookie instead of the URL, so addresses
 * never end up in browser history, analytics or referrer headers.
 */
export type PendingKind = 'signup' | 'recovery' | 'email_change' | 'email_change_current';
const NAME: Record<PendingKind, string> = {
  signup: 'gp_pending_signup',
  recovery: 'gp_pending_recovery',
  email_change: 'gp_pending_email_change',
  // Holds the new address for which the current address's code has passed (step 1 of 2).
  email_change_current: 'gp_pending_email_change_current',
};
const MAX_AGE = 30 * 60;

const base = () => ({
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/',
  maxAge: MAX_AGE,
});

export async function setPending(kind: PendingKind, value: string) {
  (await cookies()).set(NAME[kind], value, base());
}
export async function getPending(kind: PendingKind) {
  return (await cookies()).get(NAME[kind])?.value ?? null;
}
export async function clearPending(kind: PendingKind) {
  (await cookies()).set(NAME[kind], '', { ...base(), maxAge: 0 });
}

/** Marks that the current session was just created by a successful recovery-OTP verification. */
const RECOVERY_OK = 'gp_recovery_ok';
export async function markRecoveryVerified() {
  (await cookies()).set(RECOVERY_OK, '1', { ...base(), maxAge: 15 * 60 });
}
export async function isRecoveryVerified() {
  return (await cookies()).get(RECOVERY_OK)?.value === '1';
}
export async function clearRecoveryVerified() {
  (await cookies()).set(RECOVERY_OK, '', { ...base(), maxAge: 0 });
}
