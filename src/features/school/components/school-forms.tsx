'use client';

import * as React from 'react';
import { Check, Copy, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Field, FormError, fieldProps } from '@/components/forms/field';
import { useServerForm } from '@/components/forms/use-server-form';
import { useActionRunner } from '@/components/forms/use-action';
import { Badge } from '@/components/ui/badge';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  academicTermSchema,
  academicYearSchema,
  createSchoolSchema,
  inviteSchema,
  schoolSettingsSchema,
} from '@/lib/validations/domain';
import {
  createAcademicTermAction,
  createAcademicYearAction,
  createInvitationAction,
  deleteAcademicTermAction,
  platformCreateSchoolAction,
  platformAddSchoolAdminAction,
  platformSetSchoolStatusAction,
  revokeInvitationAction,
  removeMembershipAction,
  setAcademicYearArchivedAction,
  setCurrentAcademicYearAction,
  setCurrentTermAction,
  setMembershipStatusAction,
  updateSchoolSettingsAction,
} from '@/features/school/actions';

const TZ_FALLBACK = [
  'UTC',
  'Europe/London',
  'America/New_York',
  'America/Los_Angeles',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Australia/Sydney',
];

const noopSubscribe = () => () => {};
const readSupportedZones = (() => {
  let cache: string[] | null = null;
  return () => {
    if (!cache)
      cache =
        (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.(
          'timeZone',
        ) ?? [];
    return cache;
  };
})();

export function useTimeZoneOptions(current: string) {
  const supported = React.useSyncExternalStore(
    noopSubscribe,
    readSupportedZones,
    () => [] as string[],
  );
  return React.useMemo(
    () =>
      supported.length ? uniq([current, 'UTC', ...supported]) : uniq([current, ...TZ_FALLBACK]),
    [current, supported],
  );
}
function uniq(values: string[]) {
  return [...new Set(values)];
}

// ---------------------------------------------------------------------------------------------
// School settings
// ---------------------------------------------------------------------------------------------

export function SchoolSettingsForm({
  defaults,
}: {
  defaults: {
    name: string;
    timezone: string;
    contactEmail: string;
    contactPhone: string;
    address: string;
    country: string;
  };
}) {
  const zones = useTimeZoneOptions(defaults.timezone);
  const { form, onSubmit, pending, formError } = useServerForm({
    schema: schoolSettingsSchema,
    defaultValues: defaults,
    action: updateSchoolSettingsAction,
    successMessage: 'School details saved',
  });
  const {
    register,
    formState: { errors },
  } = form;
  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="grid gap-5 sm:grid-cols-2"
      aria-label="School details"
    >
      <FormError message={formError} />
      <Field
        label="School name"
        htmlFor="name"
        error={errors.name?.message}
        required
        className="sm:col-span-2"
      >
        <Input {...fieldProps('name', errors.name?.message)} {...register('name')} />
      </Field>
      <Field
        label="Time zone"
        htmlFor="timezone"
        error={errors.timezone?.message}
        required
        hint="Deadlines, attendance dates and the planner use this zone."
      >
        <Select
          id="timezone"
          aria-invalid={errors.timezone ? true : undefined}
          {...register('timezone')}
        >
          {zones.map((z) => (
            <option key={z} value={z}>
              {z}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Country" htmlFor="country" error={errors.country?.message}>
        <Input {...fieldProps('country', errors.country?.message)} {...register('country')} />
      </Field>
      <Field label="Contact email" htmlFor="contactEmail" error={errors.contactEmail?.message}>
        <Input
          type="email"
          {...fieldProps('contactEmail', errors.contactEmail?.message)}
          {...register('contactEmail')}
        />
      </Field>
      <Field label="Contact phone" htmlFor="contactPhone" error={errors.contactPhone?.message}>
        <Input
          {...fieldProps('contactPhone', errors.contactPhone?.message)}
          {...register('contactPhone')}
        />
      </Field>
      <Field
        label="Address"
        htmlFor="address"
        error={errors.address?.message}
        className="sm:col-span-2"
      >
        <Input {...fieldProps('address', errors.address?.message)} {...register('address')} />
      </Field>
      <div className="flex justify-end sm:col-span-2">
        <Button type="submit" loading={pending}>
          Save school details
        </Button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------------------------
// Academic years and terms
// ---------------------------------------------------------------------------------------------

export function AcademicYearForm() {
  const { form, onSubmit, pending, formError } = useServerForm({
    schema: academicYearSchema,
    defaultValues: { name: '', startsOn: '', endsOn: '' },
    action: createAcademicYearAction,
    successMessage: 'Academic year created',
    resetOnSuccess: true,
  });
  const {
    register,
    formState: { errors },
  } = form;
  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="grid gap-4 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end"
      aria-label="Create academic year"
    >
      <FormError message={formError} className="sm:col-span-4" />
      <Field
        label="Year name"
        htmlFor="yearName"
        error={errors.name?.message}
        required
        hint="For example 2026/27"
      >
        <Input {...fieldProps('yearName', errors.name?.message)} {...register('name')} />
      </Field>
      <Field label="Starts" htmlFor="yearStart" error={errors.startsOn?.message} required>
        <Input
          type="date"
          {...fieldProps('yearStart', errors.startsOn?.message)}
          {...register('startsOn')}
        />
      </Field>
      <Field label="Ends" htmlFor="yearEnd" error={errors.endsOn?.message} required>
        <Input
          type="date"
          {...fieldProps('yearEnd', errors.endsOn?.message)}
          {...register('endsOn')}
        />
      </Field>
      <Button type="submit" loading={pending}>
        Add year
      </Button>
    </form>
  );
}

export function AcademicTermForm({ years }: { years: { id: string; name: string }[] }) {
  const { form, onSubmit, pending, formError } = useServerForm({
    schema: academicTermSchema,
    defaultValues: {
      yearId: years[0]?.id ?? '',
      name: '',
      startsOn: '',
      endsOn: '',
      sortOrder: '1',
    },
    action: createAcademicTermAction,
    successMessage: 'Term added',
    resetOnSuccess: true,
  });
  const {
    register,
    formState: { errors },
  } = form;
  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[1.2fr_1fr_1fr_1fr_auto_auto] lg:items-end"
      aria-label="Add term"
    >
      <FormError message={formError} className="sm:col-span-2 lg:col-span-6" />
      <Field label="Academic year" htmlFor="termYear" error={errors.yearId?.message} required>
        <Select {...fieldProps('termYear', errors.yearId?.message)} {...register('yearId')}>
          {years.map((y) => (
            <option key={y.id} value={y.id}>
              {y.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Term name" htmlFor="termName" error={errors.name?.message} required>
        <Input
          {...fieldProps('termName', errors.name?.message)}
          {...register('name')}
          placeholder="Autumn"
        />
      </Field>
      <Field label="Starts" htmlFor="termStart" error={errors.startsOn?.message} required>
        <Input
          type="date"
          {...fieldProps('termStart', errors.startsOn?.message)}
          {...register('startsOn')}
        />
      </Field>
      <Field label="Ends" htmlFor="termEnd" error={errors.endsOn?.message} required>
        <Input
          type="date"
          {...fieldProps('termEnd', errors.endsOn?.message)}
          {...register('endsOn')}
        />
      </Field>
      <Field label="Order" htmlFor="termOrder" error={errors.sortOrder?.message}>
        <Input
          inputMode="numeric"
          className="w-20"
          {...fieldProps('termOrder', errors.sortOrder?.message)}
          {...register('sortOrder')}
        />
      </Field>
      <Button type="submit" loading={pending} disabled={years.length === 0}>
        Add term
      </Button>
    </form>
  );
}

export function YearRowActions({
  yearId,
  isCurrent,
  archived,
}: {
  yearId: string;
  isCurrent: boolean;
  archived: boolean;
}) {
  const { run, pending } = useActionRunner();
  return (
    <div className="flex flex-wrap justify-end gap-2">
      {!isCurrent && !archived && (
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() =>
            run(() => setCurrentAcademicYearAction(yearId), { success: 'Current year updated' })
          }
        >
          Make current
        </Button>
      )}
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() =>
          run(() => setAcademicYearArchivedAction(yearId, !archived), {
            success: archived ? 'Year restored' : 'Year archived',
          })
        }
      >
        {archived ? 'Restore' : 'Archive'}
      </Button>
    </div>
  );
}

export function TermRowActions({ termId, isCurrent }: { termId: string; isCurrent: boolean }) {
  const { run, pending } = useActionRunner();
  const [confirm, setConfirm] = React.useState(false);
  return (
    <div className="flex justify-end gap-2">
      {!isCurrent && (
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() =>
            run(() => setCurrentTermAction(termId), { success: 'Current term updated' })
          }
        >
          Make current
        </Button>
      )}
      <Button
        size="icon"
        variant="ghost"
        aria-label="Delete term"
        disabled={pending}
        onClick={() => setConfirm(true)}
      >
        <Trash2 />
      </Button>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Delete this term?"
        description="Assignments in this term stay in the gradebook but are no longer linked to it. Published term grades are kept."
        confirmLabel="Delete term"
        destructive
        loading={pending}
        onConfirm={() =>
          run(() => deleteAcademicTermAction(termId), {
            success: 'Term deleted',
            onSuccess: () => setConfirm(false),
          })
        }
      />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Members and invitations
// ---------------------------------------------------------------------------------------------

export function InvitationForm({
  canInviteAdmins,
  students,
}: {
  canInviteAdmins: boolean;
  students: { id: string; name: string }[];
}) {
  const [issued, setIssued] = React.useState<string | null>(null);
  const { form, onSubmit, pending, formError } = useServerForm({
    schema: inviteSchema,
    defaultValues: { role: canInviteAdmins ? 'teacher' : 'student', email: '', studentId: '' },
    action: createInvitationAction,
    onSuccess: ({ token }) => {
      setIssued(token);
      form.reset({ role: form.getValues('role'), email: '', studentId: '' });
      toast.success('Invitation created. Copy the link now and share it securely.');
    },
  });
  const {
    register,
    watch,
    formState: { errors },
  } = form;
  const role = watch('role');
  const origin = typeof window === 'undefined' ? '' : window.location.origin;

  return (
    <div className="grid gap-4">
      <form
        onSubmit={onSubmit}
        noValidate
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[auto_1fr_1fr_auto] lg:items-end"
        aria-label="Create invitation"
      >
        <FormError message={formError} className="sm:col-span-2 lg:col-span-4" />
        <Field label="Role" htmlFor="inviteRole" error={errors.role?.message} required>
          <Select {...fieldProps('inviteRole', errors.role?.message)} {...register('role')}>
            {canInviteAdmins && <option value="teacher">Teacher</option>}
            {canInviteAdmins && <option value="school_admin">School administrator</option>}
            <option value="student">Student</option>
          </Select>
        </Field>
        {role === 'student' ? (
          <Field
            label="Link to roster student"
            htmlFor="inviteStudent"
            error={errors.studentId?.message}
            hint="Optional. Leave empty to create a new student record on acceptance."
          >
            <Select
              {...fieldProps('inviteStudent', errors.studentId?.message)}
              {...register('studentId')}
            >
              <option value="">New student record</option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <div aria-hidden className="hidden lg:block" />
        )}
        <Field
          label="Email address (optional)"
          htmlFor="inviteEmail"
          error={errors.email?.message}
          hint="If set, only this address can accept."
        >
          <Input
            type="email"
            {...fieldProps('inviteEmail', errors.email?.message)}
            {...register('email')}
            placeholder="name@school.org"
          />
        </Field>
        <Button type="submit" loading={pending}>
          Create invitation
        </Button>
      </form>
      {issued && (
        <div className="border-success/30 bg-success/5 rounded-xl border p-4">
          <p className="text-sm font-medium">Invitation link</p>
          <p className="text-muted-foreground mt-1 text-xs">
            Shown once for this session. Send it through a channel you trust. Anyone with the link
            can join with the role above until it expires or is revoked.
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <code className="bg-background min-w-0 flex-1 truncate rounded-md px-3 py-2 text-xs">{`${origin}/onboarding?code=${issued}`}</code>
            <CopyButton text={`${origin}/onboarding?code=${issued}`} />
          </div>
        </div>
      )}
    </div>
  );
}

export function CopyButton({ text, label = 'Copy link' }: { text: string; label?: string }) {
  const [copied, setCopied] = React.useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          toast.error('Copy is not available here. Select the link and copy it manually.');
        }
      }}
    >
      {copied ? <Check /> : <Copy />}
      {copied ? 'Copied' : label}
    </Button>
  );
}

export function InvitationRowActions({ invitationId }: { invitationId: string }) {
  const { run, pending } = useActionRunner();
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={pending}
      onClick={() =>
        run(() => revokeInvitationAction(invitationId), { success: 'Invitation revoked' })
      }
    >
      Revoke
    </Button>
  );
}

export function MembershipRowActions({
  membershipId,
  status,
}: {
  membershipId: string;
  status: string;
}) {
  const { run, pending } = useActionRunner();
  const [confirm, setConfirm] = React.useState(false);
  return (
    <div className="flex justify-end gap-2">
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() =>
          run(
            () =>
              setMembershipStatusAction(membershipId, status === 'active' ? 'suspended' : 'active'),
            { success: status === 'active' ? 'Access suspended' : 'Access restored' },
          )
        }
      >
        {status === 'active' ? 'Suspend' : 'Restore'}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        className="text-destructive"
        disabled={pending}
        onClick={() => setConfirm(true)}
      >
        Remove
      </Button>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Remove this member from the school?"
        description="They lose access to this school's records immediately. Their own account is not deleted."
        confirmLabel="Remove member"
        destructive
        loading={pending}
        onConfirm={() =>
          run(() => removeMembershipAction(membershipId), {
            success: 'Member removed',
            onSuccess: () => setConfirm(false),
          })
        }
      />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Platform administration
// ---------------------------------------------------------------------------------------------

export function PlatformCreateSchoolForm() {
  const zones = useTimeZoneOptions('UTC');
  const { form, onSubmit, pending, formError } = useServerForm({
    schema: createSchoolSchema,
    defaultValues: { name: '', timezone: 'UTC', contactEmail: '', adminEmail: '' },
    action: platformCreateSchoolAction,
    successMessage: 'School created',
    resetOnSuccess: true,
  });
  const {
    register,
    formState: { errors },
  } = form;
  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="grid gap-4 sm:grid-cols-2"
      aria-label="Create school"
    >
      <FormError message={formError} className="sm:col-span-2" />
      <Field label="School name" htmlFor="newSchoolName" error={errors.name?.message} required>
        <Input {...fieldProps('newSchoolName', errors.name?.message)} {...register('name')} />
      </Field>
      <Field label="Time zone" htmlFor="newSchoolTz" error={errors.timezone?.message} required>
        <Select {...fieldProps('newSchoolTz', errors.timezone?.message)} {...register('timezone')}>
          {zones.map((z) => (
            <option key={z} value={z}>
              {z}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        label="School administrator email"
        htmlFor="newSchoolAdmin"
        error={errors.adminEmail?.message}
        required
        hint="Must belong to a verified GradePilot account."
      >
        <Input
          type="email"
          {...fieldProps('newSchoolAdmin', errors.adminEmail?.message)}
          {...register('adminEmail')}
        />
      </Field>
      <Field
        label="Contact email (optional)"
        htmlFor="newSchoolContact"
        error={errors.contactEmail?.message}
      >
        <Input
          type="email"
          {...fieldProps('newSchoolContact', errors.contactEmail?.message)}
          {...register('contactEmail')}
        />
      </Field>
      <div className="flex justify-end sm:col-span-2">
        <Button type="submit" loading={pending}>
          Create school
        </Button>
      </div>
    </form>
  );
}

export function PlatformSchoolRowActions({
  schoolId,
  status,
}: {
  schoolId: string;
  status: string;
}) {
  const { run, pending } = useActionRunner();
  const [email, setEmail] = React.useState('');
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => platformAddSchoolAdminAction(schoolId, email), {
            success: 'Administrator added',
            onSuccess: () => setEmail(''),
          });
        }}
      >
        <label className="sr-only" htmlFor={`admin-${schoolId}`}>
          Administrator email
        </label>
        <Input
          id={`admin-${schoolId}`}
          type="email"
          className="h-9 w-48"
          placeholder="admin@school.org"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <Button size="sm" variant="outline" type="submit" disabled={pending || !email}>
          Add admin
        </Button>
      </form>
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() =>
          run(
            () =>
              platformSetSchoolStatusAction(schoolId, status === 'active' ? 'archived' : 'active'),
            { success: 'School status updated' },
          )
        }
      >
        {status === 'active' ? 'Archive' : 'Reactivate'}
      </Button>
      <Badge variant={status === 'active' ? 'success' : 'secondary'}>{status}</Badge>
    </div>
  );
}
