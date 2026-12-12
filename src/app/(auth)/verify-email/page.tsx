import type { Metadata } from 'next';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { OtpVerifyForm } from '@/features/auth/components/otp-verify-form';
import { resendSignupAction, verifySignupAction } from '@/features/auth/actions';
import { getPending } from '@/lib/auth/pending';
import { maskEmail } from '@/lib/utils';

export const metadata: Metadata = { title: 'Verify your email' };
export default async function VerifyEmailPage() {
  const email = await getPending('signup');
  if (!email) {
    return (
      <div className="grid gap-4 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">Verification session expired</h1>
        <p className="text-muted-foreground text-sm">
          For your security the verification step only stays open for 30 minutes. Sign in to get a
          new code, or create your account again.
        </p>
        <div className="flex justify-center gap-2">
          <Button asChild>
            <Link href="/login">Sign in</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/signup">Sign up</Link>
          </Button>
        </div>
      </div>
    );
  }
  return (
    <OtpVerifyForm
      kind="signup"
      maskedEmail={maskEmail(email)}
      verify={verifySignupAction}
      resend={resendSignupAction}
      title="Check your email"
      description="We sent a 6-digit verification code to"
      restartHref="/signup"
      restartLabel="Use a different email"
    />
  );
}
