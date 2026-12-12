'use client';
import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field, FormError, FormSuccess, fieldProps } from '@/components/forms/field';
import { PasswordInput } from '@/components/forms/password-input';
import { Turnstile, captchaEnabled } from '@/components/forms/turnstile';
import { useServerForm } from '@/components/forms/use-server-form';
import { loginSchema } from '@/lib/validations/auth';
import { loginAction } from '../actions';

const BANNERS: Record<string, string> = {
  link_invalid: 'That email link is invalid or has expired. Sign in, or request a new code.',
  unavailable:
    'This account is not currently active. Contact your school administrator or support.',
};

export function LoginForm({
  next,
  notice,
  error,
}: {
  next?: string;
  notice?: string;
  error?: string;
}) {
  const router = useRouter();
  const [token, setToken] = React.useState<string | null>(null);
  const [captchaReset, setCaptchaReset] = React.useState(0);

  const { form, onSubmit, pending, formError } = useServerForm({
    schema: loginSchema,
    defaultValues: { email: '', password: '' },
    action: async (values) => {
      if (captchaEnabled() && !token)
        return { ok: false as const, error: 'Please complete the security check.' };
      const res = await loginAction(values, next, token ?? undefined);
      if (!res.ok) setCaptchaReset((n) => n + 1);
      return res;
    },
    onSuccess: ({ redirectTo }) => {
      router.replace(redirectTo);
      router.refresh();
    },
    onFailure: (res) => {
      if (res.code === 'unconfirmed') router.push('/verify-email');
    },
  });
  const {
    register,
    formState: { errors },
  } = form;

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5" aria-label="Sign in">
      <div className="grid gap-1.5">
        <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
        <p className="text-muted-foreground text-sm">Sign in to continue to GradePilot.</p>
      </div>
      {notice === 'success' && (
        <FormSuccess message="Password updated. Sign in with your new password." />
      )}
      {error && BANNERS[error] && <FormError message={BANNERS[error]} />}
      <FormError message={formError} />

      <Field label="Email address" htmlFor="email" error={errors.email?.message}>
        <Input
          {...fieldProps('email', errors.email?.message)}
          type="email"
          inputMode="email"
          autoComplete="username"
          placeholder="you@school.org"
          {...register('email')}
        />
      </Field>
      <div className="grid gap-1.5">
        <div className="flex items-center justify-between">
          <label htmlFor="password" className="text-sm font-medium">
            Password
          </label>
          <Link
            href="/forgot-password"
            className="text-primary text-xs font-medium underline-offset-4 hover:underline"
          >
            Forgot password?
          </Link>
        </div>
        <PasswordInput
          {...fieldProps('password', errors.password?.message)}
          autoComplete="current-password"
          {...register('password')}
        />
        {errors.password && (
          <p id="password-error" role="alert" className="text-destructive text-xs">
            {errors.password.message}
          </p>
        )}
      </div>
      <Turnstile onToken={setToken} resetKey={captchaReset} />
      <Button type="submit" size="lg" loading={pending}>
        {pending ? 'Signing in…' : 'Sign in'}
      </Button>
      <p className="text-muted-foreground text-center text-sm">
        New to GradePilot?{' '}
        <Link
          href="/signup"
          className="text-primary font-medium underline-offset-4 hover:underline"
        >
          Create an account
        </Link>
      </p>
    </form>
  );
}
