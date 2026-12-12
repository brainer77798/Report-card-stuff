'use client';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Field, FormError, fieldProps } from '@/components/forms/field';
import { PasswordInput, PasswordStrengthMeter } from '@/components/forms/password-input';
import { useServerForm } from '@/components/forms/use-server-form';
import { resetPasswordSchema } from '@/lib/validations/auth';
import { resetPasswordAction } from '../actions';

export function ResetPasswordForm() {
  const router = useRouter();
  const { form, onSubmit, pending, formError } = useServerForm({
    schema: resetPasswordSchema,
    defaultValues: { password: '', confirmPassword: '' },
    action: resetPasswordAction,
    onSuccess: ({ redirectTo }) => {
      router.replace(redirectTo);
      router.refresh();
    },
    onFailure: (res) => {
      if (res.code === 'no_recovery') setTimeout(() => router.replace('/forgot-password'), 2500);
    },
  });
  const {
    register,
    watch,
    formState: { errors },
  } = form;
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5" aria-label="Choose a new password">
      <div className="grid gap-1.5">
        <h1 className="text-2xl font-semibold tracking-tight">Choose a new password</h1>
        <p className="text-muted-foreground text-sm">
          Your code was verified. Pick a strong password you don&apos;t use anywhere else.
        </p>
      </div>
      <FormError message={formError} />
      <Field label="New password" htmlFor="password" error={errors.password?.message} required>
        <PasswordInput
          {...fieldProps('password', errors.password?.message)}
          autoComplete="new-password"
          {...register('password')}
        />
        <PasswordStrengthMeter password={watch('password') ?? ''} />
      </Field>
      <Field
        label="Confirm new password"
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
      <Button type="submit" size="lg" loading={pending}>
        {pending ? 'Updating…' : 'Update password'}
      </Button>
    </form>
  );
}
