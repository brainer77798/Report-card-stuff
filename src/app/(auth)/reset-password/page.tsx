import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ResetPasswordForm } from '@/features/auth/components/reset-password-form';
import { isRecoveryVerified } from '@/lib/auth/pending';
import { getAuthUser } from '@/lib/auth/session';

export const metadata: Metadata = { title: 'Choose a new password' };
export default async function ResetPasswordPage() {
  // Only reachable straight after a successful recovery-code verification.
  if (!(await isRecoveryVerified()) || !(await getAuthUser())) redirect('/forgot-password');
  return <ResetPasswordForm />;
}
