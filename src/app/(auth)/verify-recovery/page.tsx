import type { Metadata } from 'next';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { OtpVerifyForm } from '@/features/auth/components/otp-verify-form';
import { resendRecoveryAction, verifyRecoveryAction } from '@/features/auth/actions';
import { getPending } from '@/lib/auth/pending';
import { maskEmail } from '@/lib/utils';

export const metadata: Metadata = { title: 'Enter recovery code' };
export default async function VerifyRecoveryPage() {
  const email = await getPending('recovery');
  if (!email) {
    return (
      <div className="grid gap-4 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">Recovery session expired</h1>
        <p className="text-muted-foreground text-sm">Start again to get a new recovery code.</p>
        <div className="flex justify-center">
          <Button asChild>
            <Link href="/forgot-password">Start over</Link>
          </Button>
        </div>
      </div>
    );
  }
  return (
    <OtpVerifyForm
      kind="recovery"
      maskedEmail={maskEmail(email)}
      verify={verifyRecoveryAction}
      resend={resendRecoveryAction}
      title="Enter your recovery code"
      description="If an account exists, a 6-digit code was sent to"
      restartHref="/forgot-password"
      restartLabel="Use a different email"
    />
  );
}
