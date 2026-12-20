'use client';
import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field, FormError, fieldProps } from '@/components/forms/field';
import { Turnstile, captchaEnabled } from '@/components/forms/turnstile';
import { useServerForm } from '@/components/forms/use-server-form';
import { markCodeSent } from '@/lib/auth/resend-cooldown';
import { forgotPasswordSchema } from '@/lib/validations/auth';
import { forgotPasswordAction } from '../actions';

export function ForgotPasswordForm() {
  const router = useRouter();
  const [token, setToken] = React.useState<string | null>(null);
  const [captchaReset, setCaptchaReset] = React.useState(0);
  const { form, onSubmit, pending, formError } = useServerForm({
    schema: forgotPasswordSchema,
    defaultValues: { email: '' },
    action: async (values) => {
      if (captchaEnabled() && !token)
        return { ok: false as const, error: 'Please complete the security check.' };
      const res = await forgotPasswordAction(values, token ?? undefined);
      if (!res.ok) setCaptchaReset((n) => n + 1);
      return res;
    },
    onSuccess: () => {
      markCodeSent('recovery');
      router.push('/verify-recovery');
    },
  });
  const {
    register,
    formState: { errors },
  } = form;
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5" aria-label="Reset your password">
      <div className="grid gap-1.5">
        <h1 className="text-2xl font-semibold tracking-tight">Forgot your password?</h1>
        <p className="text-muted-foreground text-sm">
          Enter your email and, if it matches an account, we&apos;ll send a 6-digit recovery code.
        </p>
      </div>
      <FormError message={formError} />
      <Field label="Email address" htmlFor="email" error={errors.email?.message}>
        <Input
          {...fieldProps('email', errors.email?.message)}
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="you@school.org"
          {...register('email')}
        />
      </Field>
      <Turnstile onToken={setToken} resetKey={captchaReset} />
      <Button type="submit" size="lg" loading={pending}>
        {pending ? 'Sending…' : 'Send recovery code'}
      </Button>
      <Link
        href="/login"
        className="text-primary flex items-center justify-center gap-1.5 text-sm font-medium underline-offset-4 hover:underline"
      >
        <ArrowLeft className="size-4" /> Back to sign in
      </Link>
    </form>
  );
}
