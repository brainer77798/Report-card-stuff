'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/misc';
import { Field, FormError, fieldProps } from '@/components/forms/field';
import { useServerForm } from '@/components/forms/use-server-form';
import { useActionRunner } from '@/components/forms/use-action';
import { maskEmail } from '@/lib/utils';
import {
  emailChangeSchema,
  notificationPrefsSchema,
  passwordChangeSchema,
  profileSchema,
} from '@/lib/validations/domain';
import { otpSchema } from '@/lib/validations/common';
import { z } from 'zod';
import {
  cancelEmailChangeAction,
  changePasswordAction,
  confirmCurrentEmailCodeAction,
  confirmNewEmailCodeAction,
  requestEmailChangeAction,
  updateNotificationPrefsAction,
  updateProfileAction,
} from '@/features/settings/actions';

export function ProfileForm({
  defaults,
  timeZones,
}: {
  defaults: {
    fullName: string;
    jobTitle: string;
    bio: string;
    teachingSubjects: string;
    timezone: string;
    theme: 'light' | 'dark' | 'system';
  };
  timeZones: string[];
}) {
  const { form, onSubmit, pending, formError } = useServerForm({
    schema: profileSchema,
    defaultValues: defaults,
    action: updateProfileAction,
    successMessage: 'Profile saved',
  });
  const {
    register,
    formState: { errors },
  } = form;
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2" aria-label="Profile">
      <FormError message={formError} className="sm:col-span-2" />
      <Field
        label="Full name"
        htmlFor="fullName"
        error={errors.fullName?.message}
        className="sm:col-span-2"
      >
        <Input {...fieldProps('fullName', errors.fullName?.message)} {...register('fullName')} />
      </Field>
      <Field label="Job title" htmlFor="jobTitle" error={errors.jobTitle?.message}>
        <Input {...fieldProps('jobTitle', errors.jobTitle?.message)} {...register('jobTitle')} />
      </Field>
      <Field
        label="Subjects you teach"
        htmlFor="teachingSubjects"
        error={errors.teachingSubjects?.message}
        hint="Separate with commas"
      >
        <Input
          {...fieldProps('teachingSubjects', errors.teachingSubjects?.message)}
          {...register('teachingSubjects')}
        />
      </Field>
      <Field label="About you" htmlFor="bio" error={errors.bio?.message} className="sm:col-span-2">
        <Textarea rows={3} {...fieldProps('bio', errors.bio?.message)} {...register('bio')} />
      </Field>
      <Field
        label="Time zone"
        htmlFor="timezone"
        error={errors.timezone?.message}
        hint="Used for due dates, the planner and attendance dates."
      >
        <Select {...fieldProps('timezone', errors.timezone?.message)} {...register('timezone')}>
          {timeZones.map((tz) => (
            <option key={tz} value={tz}>
              {tz.replaceAll('_', ' ')}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Appearance" htmlFor="theme" error={errors.theme?.message}>
        <Select {...fieldProps('theme', errors.theme?.message)} {...register('theme')}>
          <option value="system">Match my device</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </Select>
      </Field>
      <div className="flex justify-end sm:col-span-2">
        <Button type="submit" loading={pending}>
          Save profile
        </Button>
      </div>
    </form>
  );
}

export function NotificationPrefsForm({
  defaults,
}: {
  defaults: z.infer<typeof notificationPrefsSchema>;
}) {
  const { form, onSubmit, pending, formError } = useServerForm({
    schema: notificationPrefsSchema,
    defaultValues: defaults,
    action: updateNotificationPrefsAction,
    successMessage: 'Notification settings saved',
  });
  const { register } = form;
  const items: {
    key: keyof z.infer<typeof notificationPrefsSchema>;
    label: string;
    hint: string;
  }[] = [
    { key: 'assignments', label: 'New assignments', hint: 'When work is published to your class' },
    { key: 'deadlines', label: 'Deadlines', hint: 'Reminders before work is due' },
    { key: 'grades', label: 'Grades published', hint: 'When a grade or term result is published' },
    { key: 'feedback', label: 'Feedback', hint: 'When a teacher leaves a comment' },
    { key: 'attendance', label: 'Attendance', hint: 'When your attendance changes' },
    { key: 'reminders', label: 'Planner reminders', hint: 'Reminders you set in the planner' },
    { key: 'announcements', label: 'Announcements', hint: 'School and class announcements' },
  ];
  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="grid gap-4"
      aria-label="Notification preferences"
    >
      <FormError message={formError} />
      <p className="text-muted-foreground text-sm">
        Notifications always appear in the app. These settings control which ones are also used for
        reminders.
      </p>
      <fieldset className="grid gap-3">
        <legend className="sr-only">Notification types</legend>
        {items.map((i) => (
          <label key={i.key} className="flex items-start gap-3 rounded-lg border p-3">
            <Checkbox className="mt-1" {...register(i.key)} />
            <span>
              <span className="block text-sm font-medium">{i.label}</span>
              <span className="text-muted-foreground block text-xs">{i.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="flex justify-end">
        <Button type="submit" loading={pending}>
          Save notification settings
        </Button>
      </div>
    </form>
  );
}

export function PasswordForm() {
  const router = useRouter();
  const { form, onSubmit, pending, formError } = useServerForm({
    schema: passwordChangeSchema,
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
    action: changePasswordAction,
    successMessage: 'Password changed',
    resetOnSuccess: true,
    onSuccess: () => router.refresh(),
  });
  const {
    register,
    formState: { errors },
  } = form;
  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="grid max-w-md gap-4"
      aria-label="Change password"
      autoComplete="off"
    >
      <FormError message={formError} />
      <Field
        label="Current password"
        htmlFor="currentPassword"
        error={errors.currentPassword?.message}
      >
        <Input
          type="password"
          autoComplete="current-password"
          {...fieldProps('currentPassword', errors.currentPassword?.message)}
          {...register('currentPassword')}
        />
      </Field>
      <Field
        label="New password"
        htmlFor="newPassword"
        error={errors.newPassword?.message}
        hint="At least 10 characters, with upper and lower case letters and a number."
      >
        <Input
          type="password"
          autoComplete="new-password"
          {...fieldProps('newPassword', errors.newPassword?.message)}
          {...register('newPassword')}
        />
      </Field>
      <Field
        label="Confirm new password"
        htmlFor="confirmPassword"
        error={errors.confirmPassword?.message}
      >
        <Input
          type="password"
          autoComplete="new-password"
          {...fieldProps('confirmPassword', errors.confirmPassword?.message)}
          {...register('confirmPassword')}
        />
      </Field>
      <div className="flex justify-end">
        <Button type="submit" loading={pending}>
          Change password
        </Button>
      </div>
    </form>
  );
}

export function EmailChangeForms({
  currentEmail,
  pendingEmail,
  currentVerified,
}: {
  currentEmail: string;
  pendingEmail: string | null;
  /** True once the code sent to the current address has passed (step 1 of 2). */
  currentVerified: boolean;
}) {
  const router = useRouter();
  const request = useServerForm({
    schema: emailChangeSchema,
    defaultValues: { newEmail: '' },
    action: requestEmailChangeAction,
    successMessage: 'Codes sent. Enter the code from your current address first.',
    resetOnSuccess: true,
    onSuccess: () => router.refresh(),
  });
  const confirmCurrent = useServerForm({
    schema: z.object({ currentCode: otpSchema }),
    defaultValues: { currentCode: '' },
    action: confirmCurrentEmailCodeAction,
    successMessage: 'Current address confirmed. Now enter the code sent to the new address.',
    resetOnSuccess: true,
    onSuccess: () => router.refresh(),
  });
  const confirmNew = useServerForm({
    schema: z.object({ newCode: otpSchema }),
    defaultValues: { newCode: '' },
    action: confirmNewEmailCodeAction,
    successMessage: 'Email address changed',
    resetOnSuccess: true,
    onSuccess: () => router.refresh(),
  });
  const cancel = useActionRunner();

  if (pendingEmail && !currentVerified) {
    return (
      <div className="grid max-w-md gap-4">
        <p className="text-muted-foreground text-sm">
          Step 1 of 2: enter the six-digit code we sent to your current address (
          {maskEmail(currentEmail)}).
        </p>
        <form
          onSubmit={confirmCurrent.onSubmit}
          noValidate
          className="grid gap-4"
          aria-label="Confirm your current address"
        >
          <FormError message={confirmCurrent.formError} />
          <Field
            label="Code sent to your current address"
            htmlFor="currentCode"
            error={confirmCurrent.form.formState.errors.currentCode?.message}
          >
            <Input
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              {...fieldProps(
                'currentCode',
                confirmCurrent.form.formState.errors.currentCode?.message,
              )}
              {...confirmCurrent.form.register('currentCode')}
            />
          </Field>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={cancel.pending}
              onClick={() =>
                cancel.run(() => cancelEmailChangeAction(), { success: 'Email change cancelled' })
              }
            >
              Cancel change
            </Button>
            <Button type="submit" loading={confirmCurrent.pending}>
              Continue
            </Button>
          </div>
        </form>
      </div>
    );
  }

  if (pendingEmail) {
    return (
      <div className="grid max-w-md gap-4">
        <p className="text-muted-foreground text-sm">
          Step 2 of 2: enter the six-digit code we sent to {maskEmail(pendingEmail)}. Your current
          address is confirmed.
        </p>
        <form
          onSubmit={confirmNew.onSubmit}
          noValidate
          className="grid gap-4"
          aria-label="Confirm the new email address"
        >
          <FormError message={confirmNew.formError} />
          <Field
            label="Code sent to your new address"
            htmlFor="newCode"
            error={confirmNew.form.formState.errors.newCode?.message}
          >
            <Input
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              {...fieldProps('newCode', confirmNew.form.formState.errors.newCode?.message)}
              {...confirmNew.form.register('newCode')}
            />
          </Field>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={cancel.pending}
              onClick={() =>
                cancel.run(() => cancelEmailChangeAction(), { success: 'Email change cancelled' })
              }
            >
              Cancel change
            </Button>
            <Button type="submit" loading={confirmNew.pending}>
              Confirm new email
            </Button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <form
      onSubmit={request.onSubmit}
      noValidate
      className="grid max-w-md gap-4"
      aria-label="Change email address"
    >
      <p className="text-muted-foreground text-sm">Current address: {maskEmail(currentEmail)}</p>
      <FormError message={request.formError} />
      <Field
        label="New email address"
        htmlFor="newEmail"
        error={request.form.formState.errors.newEmail?.message}
      >
        <Input
          type="email"
          autoComplete="email"
          {...fieldProps('newEmail', request.form.formState.errors.newEmail?.message)}
          {...request.form.register('newEmail')}
        />
      </Field>
      <div className="flex justify-end">
        <Button type="submit" loading={request.pending}>
          Send codes
        </Button>
      </div>
    </form>
  );
}
