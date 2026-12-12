'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Field, FormError, fieldProps } from '@/components/forms/field';
import { useServerForm } from '@/components/forms/use-server-form';
import { useActionRunner } from '@/components/forms/use-action';
import { Notice } from '@/components/ui/feedback';
import { CopyButton } from '@/features/school/components/school-forms';
import { parseCsv } from '@/lib/csv';
import { studentSchema } from '@/lib/validations/domain';
import {
  createStudentAction,
  deleteStudentAction,
  importStudentsAction,
  updateStudentAction,
  type ImportRowIssue,
} from '@/features/students/actions';
import { createInvitationAction } from '@/features/school/actions';
import { toast } from 'sonner';

const STATUS_OPTIONS = [
  ['active', 'Active'],
  ['inactive', 'Inactive'],
  ['graduated', 'Graduated'],
  ['withdrawn', 'Withdrawn'],
] as const;

interface StudentDefaults {
  fullName: string;
  studentNumber: string;
  email: string;
  gradeLevel: string;
  enrollmentDate: string;
  status: 'active' | 'inactive' | 'graduated' | 'withdrawn';
}

const blankStudent = (): StudentDefaults => ({
  fullName: '',
  studentNumber: '',
  email: '',
  gradeLevel: '',
  enrollmentDate: new Date().toISOString().slice(0, 10),
  status: 'active',
});

function StudentFields({
  form,
}: {
  form: ReturnType<typeof useServerForm<typeof studentSchema>>['form'];
}) {
  const {
    register,
    formState: { errors },
  } = form;
  return (
    <>
      <Field label="Full name" htmlFor="sFullName" error={errors.fullName?.message} required>
        <Input
          {...fieldProps('sFullName', errors.fullName?.message)}
          autoComplete="off"
          {...register('fullName')}
        />
      </Field>
      <Field
        label="Student number"
        htmlFor="sNumber"
        error={errors.studentNumber?.message}
        hint="Unique within the school. Optional."
      >
        <Input
          {...fieldProps('sNumber', errors.studentNumber?.message)}
          autoComplete="off"
          {...register('studentNumber')}
        />
      </Field>
      <Field
        label="Email (optional)"
        htmlFor="sEmail"
        error={errors.email?.message}
        hint="Stored on the roster only. It does not create a login."
      >
        <Input
          type="email"
          {...fieldProps('sEmail', errors.email?.message)}
          {...register('email')}
        />
      </Field>
      <Field label="Grade level" htmlFor="sGrade" error={errors.gradeLevel?.message}>
        <Input
          {...fieldProps('sGrade', errors.gradeLevel?.message)}
          placeholder="e.g. 7"
          {...register('gradeLevel')}
        />
      </Field>
      <Field
        label="Enrolment date"
        htmlFor="sEnrolled"
        error={errors.enrollmentDate?.message}
        required
      >
        <Input
          type="date"
          {...fieldProps('sEnrolled', errors.enrollmentDate?.message)}
          {...register('enrollmentDate')}
        />
      </Field>
      <Field label="Status" htmlFor="sStatus" error={errors.status?.message} required>
        <Select {...fieldProps('sStatus', errors.status?.message)} {...register('status')}>
          {STATUS_OPTIONS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>
      </Field>
    </>
  );
}

export function NewStudentDialog() {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const { form, onSubmit, pending, formError } = useServerForm({
    schema: studentSchema,
    defaultValues: blankStudent(),
    action: createStudentAction,
    successMessage: 'Student added',
    onSuccess: ({ id }) => {
      setOpen(false);
      form.reset(blankStudent());
      router.push(`/students/${id}`);
    },
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>Add student</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add a student</DialogTitle>
          <DialogDescription>
            Students are roster records. They can sign in later through an invitation.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate className="grid gap-4" aria-label="Add student">
          <FormError message={formError} />
          <StudentFields form={form} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={pending}>
              Save student
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function EditStudentForm({
  studentId,
  defaults,
}: {
  studentId: string;
  defaults: StudentDefaults;
}) {
  const { form, onSubmit, pending, formError } = useServerForm({
    schema: studentSchema,
    defaultValues: defaults,
    action: (values) => updateStudentAction(studentId, values),
    successMessage: 'Student details saved',
  });
  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="grid gap-4 sm:grid-cols-2"
      aria-label="Student details"
    >
      <FormError message={formError} className="sm:col-span-2" />
      <StudentFields form={form} />
      <div className="flex justify-end sm:col-span-2">
        <Button type="submit" loading={pending}>
          Save changes
        </Button>
      </div>
    </form>
  );
}

export function DeleteStudentButton({ studentId, name }: { studentId: string; name: string }) {
  const router = useRouter();
  const { run, pending } = useActionRunner();
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button variant="outline" className="text-destructive" onClick={() => setOpen(true)}>
        <Trash2 /> Delete permanently
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Permanently delete ${name}?`}
        description="This removes the student, their enrolments, attendance and every grade and comment. It cannot be undone. Setting the status to withdrawn keeps the history and is usually the right choice."
        confirmLabel="Delete permanently"
        destructive
        loading={pending}
        onConfirm={() =>
          run(() => deleteStudentAction(studentId), {
            success: 'Student deleted',
            onSuccess: () => router.push('/students'),
          })
        }
      />
    </>
  );
}

/** Issues a single-use invitation linked to this roster record so the student can claim their own account. */
export function InviteStudentPanel({ studentId, linked }: { studentId: string; linked: boolean }) {
  const [link, setLink] = React.useState<string | null>(null);
  const { run, pending } = useActionRunner();
  if (linked)
    return (
      <p className="text-muted-foreground text-sm">
        This roster record is linked to a student account.
      </p>
    );
  return (
    <div className="grid gap-3">
      <p className="text-muted-foreground text-sm">
        Create a single-use invitation link. The student signs up with their own email and claims
        this record.
      </p>
      <div>
        <Button
          variant="outline"
          disabled={pending}
          onClick={() =>
            run(() => createInvitationAction({ role: 'student', email: '', studentId }), {
              success: 'Invitation created',
              onSuccess: ({ token }) =>
                setLink(`${window.location.origin}/onboarding?code=${token}`),
            })
          }
        >
          Create invitation link
        </Button>
      </div>
      {link && (
        <div className="border-success/30 bg-success/5 grid gap-2 rounded-xl border p-3">
          <code className="text-xs break-all">{link}</code>
          <div>
            <CopyButton text={link} />
          </div>
          <p className="text-muted-foreground text-xs">
            Shown once. Send it securely; it expires in 14 days.
          </p>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// CSV import
// ---------------------------------------------------------------------------------------------

const HEADER_ALIASES: Record<string, string> = {
  full_name: 'fullName',
  name: 'fullName',
  student_name: 'fullName',
  full: 'fullName',
  student_number: 'studentNumber',
  number: 'studentNumber',
  id: 'studentNumber',
  email: 'email',
  grade_level: 'gradeLevel',
  grade: 'gradeLevel',
  year_group: 'gradeLevel',
  enrollment_date: 'enrollmentDate',
  enrolled: 'enrollmentDate',
  enrolment_date: 'enrollmentDate',
  status: 'status',
};

export function mapCsvRows(text: string): { rows: Record<string, string>[]; error?: string } {
  let table: string[][];
  try {
    table = parseCsv(text, 500);
  } catch (err) {
    return { rows: [], error: err instanceof Error ? err.message : 'The file could not be read.' };
  }
  if (table.length < 2)
    return { rows: [], error: 'The file needs a header row and at least one student.' };
  const headers = (table[0] ?? []).map(
    (h) =>
      HEADER_ALIASES[
        h
          .trim()
          .toLowerCase()
          .replace(/[\s-]+/g, '_')
      ] ?? '',
  );
  if (!headers.includes('fullName'))
    return { rows: [], error: 'The header row must include a "full_name" column.' };
  const rows = table.slice(1).map((cells) => {
    const out: Record<string, string> = {};
    headers.forEach((key, i) => {
      if (key) out[key] = (cells[i] ?? '').trim();
    });
    return out;
  });
  return { rows };
}

export function ImportStudentsDialog() {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [text, setText] = React.useState('');
  const [parsed, setParsed] = React.useState<{
    rows: Record<string, string>[];
    error?: string;
  } | null>(null);
  const [issues, setIssues] = React.useState<ImportRowIssue[]>([]);
  const [pending, startTransition] = React.useTransition();

  const preview = (value: string) => {
    setText(value);
    setIssues([]);
    setParsed(value.trim() ? mapCsvRows(value) : null);
  };

  const submit = () => {
    const rows = parsed?.rows;
    if (!rows?.length) return;
    startTransition(async () => {
      let result;
      try {
        result = await importStudentsAction(rows);
      } catch {
        toast.error('We could not reach the server. Check your connection and try again.');
        return;
      }
      if (!result.ok) {
        setIssues(result.issues ?? []);
        toast.error(result.error);
        return;
      }
      toast.success(`${result.data.inserted} students imported`);
      setOpen(false);
      preview('');
      router.refresh();
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Upload /> Import CSV
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import students from CSV</DialogTitle>
          <DialogDescription>
            Headers: <code>full_name</code> (required), <code>student_number</code>,{' '}
            <code>email</code>, <code>grade_level</code>, <code>enrollment_date</code> (YYYY-MM-DD),{' '}
            <code>status</code>. Up to 500 rows. Nothing is imported unless every row is valid.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <Field label="Choose a file" htmlFor="csvFile">
            <input
              id="csvFile"
              type="file"
              accept=".csv,text/csv"
              className="file:bg-accent text-sm file:mr-3 file:rounded-md file:border-0 file:px-3 file:py-2 file:text-sm file:font-medium"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (file) preview(await file.text());
              }}
            />
          </Field>
          <Field label="Or paste CSV" htmlFor="csvText">
            <Textarea
              id="csvText"
              rows={5}
              className="font-mono text-xs"
              value={text}
              onChange={(e) => preview(e.target.value)}
              placeholder={'full_name,student_number,grade_level\nAda Lovelace,S-1001,7'}
            />
          </Field>
          {parsed?.error && <Notice tone="warning">{parsed.error}</Notice>}
          {parsed && !parsed.error && (
            <p className="text-muted-foreground text-sm" aria-live="polite">
              {parsed.rows.length} row{parsed.rows.length === 1 ? '' : 's'} ready. First:{' '}
              {parsed.rows[0]?.fullName || '—'}
            </p>
          )}
          {issues.length > 0 && (
            <div
              role="alert"
              className="border-destructive/30 bg-destructive/5 rounded-lg border p-3 text-sm"
            >
              <p className="text-destructive font-medium">Fix these rows and try again:</p>
              <ul className="mt-2 max-h-40 list-disc overflow-auto pl-5">
                {issues.slice(0, 20).map((i) => (
                  <li key={`${i.row}-${i.message}`}>
                    Row {i.row}: {i.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            onClick={submit}
            loading={pending}
            disabled={!parsed?.rows.length || !!parsed?.error}
          >
            Import {parsed?.rows.length ? parsed.rows.length : ''} students
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
