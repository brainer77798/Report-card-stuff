'use client';
import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Controller } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/misc';
import { Field, FormError, fieldProps } from '@/components/forms/field';
import { PasswordInput, PasswordStrengthMeter } from '@/components/forms/password-input';
import { Turnstile, captchaEnabled } from '@/components/forms/turnstile';
import { useServerForm } from '@/components/forms/use-server-form';
import { markCodeSent } from '@/lib/auth/resend-cooldown';
import { ACCOUNT_TYPES, signUpSchema } from '@/lib/validations/auth';
import { cn } from '@/lib/utils';
import { signUpAction } from '../actions';

export function SignupForm() {
  const router = useRouter();
  const [token, setToken] = React.useState<string | null>(null);
  const [captchaReset, setCaptchaReset] = React.useState(0);

  const { form, onSubmit, pending, formError } = useServerForm({
    schema: signUpSchema,
    defaultValues: {
      fullName: '',
      email: '',
      password: '',
      confirmPassword: '',
      accountType: 'teacher',
      acceptTerms: false as unknown as true,
    },
    action: async (values) => {
      if (captchaEnabled() && !token)
        return { ok: false as const, error: 'Please complete the security check.' };
      const res = await signUpAction(values, token ?? undefined);
      if (!res.ok) setCaptchaReset((n) => n + 1);
      return res;
    },
    onSuccess: () => {
      markCodeSent('signup');
      router.push('/verify-email');
    },
  });
  const {
    register,
    control,
    watch,
    formState: { errors },
  } = form;
  const password = watch('password') ?? '';

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5" aria-label="Create your account">
      <div className="grid gap-1.5">
        <h1 className="text-2xl font-semibold tracking-tight">Create your account</h1>
        <p className="text-muted-foreground text-sm">
          Start in minutes. We&apos;ll email you a 6-digit code to confirm your address.
        </p>
      </div>

      <FormError message={formError} />

      <fieldset className="grid gap-2">
        <legend className="mb-1.5 text-sm font-medium">I am a…</legend>
        <Controller
          control={control}
          name="accountType"
          render={({ field }) => (
            <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Account type">
              {ACCOUNT_TYPES.map((t) => (
                <label
                  key={t.value}
                  className={cn(
                    'bg-card has-[:checked]:border-primary has-[:checked]:bg-accent has-[:focus-visible]:ring-ring flex cursor-pointer flex-col gap-0.5 rounded-xl border p-3 text-sm transition-colors has-[:focus-visible]:ring-2',
                    field.value === t.value && 'border-primary bg-accent',
                  )}
                >
                  <input
                    type="radio"
                    className="sr-only"
                    name={field.name}
                    value={t.value}
                    checked={field.value === t.value}
                    onChange={() => field.onChange(t.value)}
                  />
                  <span className="font-medium">{t.label}</span>
                  <span className="text-muted-foreground text-xs leading-snug">
                    {t.description}
                  </span>
                </label>
              ))}
            </div>
          )}
        />
        {errors.accountType && (
          <p role="alert" className="text-destructive text-xs">
            {errors.accountType.message}
          </p>
        )}
      </fieldset>

      <Field label="Full name" htmlFor="fullName" error={errors.fullName?.message} required>
        <Input
          {...fieldProps('fullName', errors.fullName?.message)}
          autoComplete="name"
          placeholder="Ada Lovelace"
          {...register('fullName')}
        />
      </Field>
      <Field label="Email address" htmlFor="email" error={errors.email?.message} required>
        <Input
          {...fieldProps('email', errors.email?.message)}
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="you@school.org"
          {...register('email')}
        />
      </Field>
      <Field label="Password" htmlFor="password" error={errors.password?.message} required>
        <PasswordInput
          {...fieldProps('password', errors.password?.message)}
          autoComplete="new-password"
          {...register('password')}
        />
        <PasswordStrengthMeter password={password} />
      </Field>
      <Field
        label="Confirm password"
        htmlFor="confirmPassword"
        error={errors.confirmPassword?.message}
        required
      >
        <PasswordInput
          {...fieldProps('confirmPassword', errors.confirmPassword?.message)}
          autoComplete="new-password"
          {...register('confirmPassword')}
        />
      </Field>

      <div className="grid gap-1.5">
        <label className="flex items-start gap-2.5 text-sm">
          <Checkbox
            className="mt-0.5"
            aria-invalid={errors.acceptTerms ? true : undefined}
            {...register('acceptTerms')}
          />
          <span>
            I agree to the{' '}
            <Link
              href="/terms"
              className="text-primary font-medium underline-offset-4 hover:underline"
            >
              Terms
            </Link>{' '}
            and{' '}
            <Link
              href="/privacy"
              className="text-primary font-medium underline-offset-4 hover:underline"
            >
              Privacy Policy
            </Link>
            .
          </span>
        </label>
        {errors.acceptTerms && (
          <p role="alert" className="text-destructive text-xs">
            {errors.acceptTerms.message}
          </p>
        )}
      </div>

      <Turnstile onToken={setToken} resetKey={captchaReset} />
      <Button type="submit" size="lg" loading={pending}>
        {pending ? 'Creating account…' : 'Create account'}
      </Button>
      <p className="text-muted-foreground text-center text-sm">
        Already have an account?{' '}
        <Link href="/login" className="text-primary font-medium underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}
