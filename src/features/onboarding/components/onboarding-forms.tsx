'use client';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Field, FormError, fieldProps } from '@/components/forms/field';
import { useServerForm } from '@/components/forms/use-server-form';
import { createSchoolOnboardingSchema, joinSchoolSchema } from '../schemas';
import { createSchoolOnboardingAction, joinSchoolOnboardingAction } from '../actions';

interface Props {
  intent: 'teacher' | 'student' | 'school_admin';
  fullName: string;
  /** Invitation code carried in the link (?code=...). Pre-fills the join form. */
  initialCode?: string;
}

function defaultYear() {
  const now = new Date();
  const startYear = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
  return {
    name: `${startYear}/${String(startYear + 1).slice(2)}`,
    start: `${startYear}-09-01`,
    end: `${startYear + 1}-06-30`,
  };
}

const noopSubscribe = () => () => {};

/** Read once and cached, so useSyncExternalStore gets a stable snapshot. */
const readZones = (() => {
  let cache: string[] | null = null;
  return () => {
    if (!cache) {
      const supported =
        (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.(
          'timeZone',
        ) ?? [];
      cache = ['UTC', ...supported.filter((z) => z !== 'UTC')];
    }
    return cache;
  };
})();

/** Server render uses UTC; the browser then swaps in the real list without a hydration mismatch. */
function useTimeZones() {
  const zones = React.useSyncExternalStore(noopSubscribe, readZones, () => ['UTC']);
  const local = React.useSyncExternalStore(
    noopSubscribe,
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    () => 'UTC',
  );
  return { zones, local };
}

function CreateSchoolForm({ intent, fullName }: Props) {
  const router = useRouter();
  const year = defaultYear();
  const { zones, local } = useTimeZones();
  const isTeacher = intent === 'teacher';
  const { form, onSubmit, pending, formError } = useServerForm({
    schema: createSchoolOnboardingSchema,
    defaultValues: {
      fullName,
      kind: isTeacher ? 'individual' : 'school',
      schoolName: '',
      country: '',
      contactEmail: '',
      timezone: 'UTC',
      yearName: year.name,
      yearStart: year.start,
      yearEnd: year.end,
      jobTitle: '',
      teachingSubjects: '',
    },
    action: createSchoolOnboardingAction,
    onSuccess: ({ redirectTo }) => {
      router.replace(redirectTo);
      router.refresh();
    },
  });
  const {
    register,
    setValue,
    watch,
    formState: { errors },
  } = form;
  React.useEffect(() => setValue('timezone', local), [local, setValue]);
  const kind = watch('kind');

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5" aria-label="Set up your school">
      <FormError message={formError} />
      <Field label="Your full name" htmlFor="fullName" error={errors.fullName?.message} required>
        <Input
          {...fieldProps('fullName', errors.fullName?.message)}
          autoComplete="name"
          {...register('fullName')}
        />
      </Field>
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">What are you setting up?</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {(
            [
              [
                'individual',
                'My own classroom',
                'A personal workspace. You are teacher and administrator.',
              ],
              [
                'school',
                'A school / institution',
                'Invite teachers and students and manage everything centrally.',
              ],
            ] as const
          ).map(([value, title, body]) => (
            <label
              key={value}
              className="bg-card has-[:checked]:border-primary has-[:checked]:bg-accent has-[:focus-visible]:ring-ring flex cursor-pointer flex-col gap-0.5 rounded-xl border p-3 text-sm has-[:focus-visible]:ring-2"
            >
              <input type="radio" value={value} className="sr-only" {...register('kind')} />
              <span className="font-medium">{title}</span>
              <span className="text-muted-foreground text-xs">{body}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <Field
        label={kind === 'school' ? 'School name' : 'Workspace name'}
        htmlFor="schoolName"
        error={errors.schoolName?.message}
        required
      >
        <Input
          {...fieldProps('schoolName', errors.schoolName?.message)}
          placeholder={kind === 'school' ? 'Riverside Academy' : 'Ms. Lovelace’s Classroom'}
          {...register('schoolName')}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Time zone" htmlFor="timezone" error={errors.timezone?.message} required>
          <Select {...fieldProps('timezone', errors.timezone?.message)} {...register('timezone')}>
            {zones.map((z) => (
              <option key={z} value={z}>
                {z}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Country" htmlFor="country" error={errors.country?.message}>
          <Input
            {...fieldProps('country', errors.country?.message)}
            autoComplete="country-name"
            {...register('country')}
          />
        </Field>
      </div>
      {kind === 'school' && (
        <Field
          label="Institution contact email"
          htmlFor="contactEmail"
          error={errors.contactEmail?.message}
          hint="Shown to members who need to reach your office."
        >
          <Input
            {...fieldProps('contactEmail', errors.contactEmail?.message, 'x')}
            type="email"
            {...register('contactEmail')}
          />
        </Field>
      )}
      <div className="bg-muted/40 grid gap-4 rounded-xl border p-4">
        <p className="text-sm font-medium">
          Academic year{' '}
          <span className="text-muted-foreground font-normal">
            (split into three terms; you can edit these later)
          </span>
        </p>
        <Field label="Name" htmlFor="yearName" error={errors.yearName?.message} required>
          <Input {...fieldProps('yearName', errors.yearName?.message)} {...register('yearName')} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Starts" htmlFor="yearStart" error={errors.yearStart?.message} required>
            <Input
              type="date"
              {...fieldProps('yearStart', errors.yearStart?.message)}
              {...register('yearStart')}
            />
          </Field>
          <Field label="Ends" htmlFor="yearEnd" error={errors.yearEnd?.message} required>
            <Input
              type="date"
              {...fieldProps('yearEnd', errors.yearEnd?.message)}
              {...register('yearEnd')}
            />
          </Field>
        </div>
      </div>
      {isTeacher && (
        <div className="grid gap-4">
          <Field
            label="Job title"
            htmlFor="jobTitle"
            error={errors.jobTitle?.message}
            hint="Optional"
          >
            <Input
              {...fieldProps('jobTitle', errors.jobTitle?.message, 'x')}
              {...register('jobTitle')}
            />
          </Field>
          <Field
            label="Subjects you teach"
            htmlFor="teachingSubjects"
            error={errors.teachingSubjects?.message}
            hint="Optional — comma separated, e.g. Mathematics, Physics"
          >
            <Input
              {...fieldProps('teachingSubjects', errors.teachingSubjects?.message, 'x')}
              {...register('teachingSubjects')}
            />
          </Field>
        </div>
      )}
      <Button type="submit" size="lg" loading={pending}>
        {pending ? 'Creating…' : 'Create and continue'}
      </Button>
    </form>
  );
}

function JoinForm({ intent, fullName, initialCode }: Props) {
  const router = useRouter();
  const { form, onSubmit, pending, formError } = useServerForm({
    schema: joinSchoolSchema,
    defaultValues: { fullName, inviteCode: initialCode ?? '', jobTitle: '', teachingSubjects: '' },
    action: joinSchoolOnboardingAction,
    onSuccess: ({ redirectTo }) => {
      router.replace(redirectTo);
      router.refresh();
    },
  });
  const {
    register,
    formState: { errors },
  } = form;
  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="grid gap-5"
      aria-label="Join with an invitation code"
    >
      <FormError message={formError} />
      <Field
        label="Your full name"
        htmlFor="join-fullName"
        error={errors.fullName?.message}
        required
      >
        <Input
          {...fieldProps('join-fullName', errors.fullName?.message)}
          autoComplete="name"
          {...register('fullName')}
        />
      </Field>
      <Field
        label="Invitation code"
        htmlFor="inviteCode"
        error={errors.inviteCode?.message}
        required
        hint={
          intent === 'student'
            ? 'Ask your teacher or school office for your invitation code. Codes are tied to the email you registered with.'
            : 'Paste the code from your school administrator.'
        }
      >
        <Input
          {...fieldProps('inviteCode', errors.inviteCode?.message, 'x')}
          autoComplete="off"
          spellCheck={false}
          className="font-mono"
          {...register('inviteCode')}
        />
      </Field>
      {intent === 'teacher' && (
        <Field label="Subjects you teach" htmlFor="join-subjects" hint="Optional — comma separated">
          <Input id="join-subjects" {...register('teachingSubjects')} />
        </Field>
      )}
      <Button type="submit" size="lg" loading={pending}>
        {pending ? 'Joining…' : 'Join school'}
      </Button>
    </form>
  );
}

export function OnboardingForms({ intent, fullName, initialCode }: Props) {
  const defaultTab = intent === 'student' || initialCode ? 'join' : 'create';
  return (
    <Tabs defaultValue={defaultTab}>
      <TabsList className="w-full" aria-label="Setup options">
        {intent !== 'student' && (
          <TabsTrigger value="create" className="flex-1">
            {intent === 'teacher' ? 'Start my classroom' : 'Create a school'}
          </TabsTrigger>
        )}
        <TabsTrigger value="join" className="flex-1">
          I have an invitation code
        </TabsTrigger>
      </TabsList>
      {intent !== 'student' && (
        <TabsContent value="create">
          <CreateSchoolForm intent={intent} fullName={fullName} />
        </TabsContent>
      )}
      <TabsContent value="join">
        <JoinForm intent={intent} fullName={fullName} initialCode={initialCode} />
      </TabsContent>
    </Tabs>
  );
}
