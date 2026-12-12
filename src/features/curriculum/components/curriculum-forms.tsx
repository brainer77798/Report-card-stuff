'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/misc';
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
import { Badge } from '@/components/ui/badge';
import {
  assignSubjectSchema,
  classSchema,
  parseCategoryTemplate,
  subjectSchema,
} from '@/lib/validations/domain';
import {
  assignSubjectAction,
  createClassAction,
  createSubjectAction,
  enrollStudentsAction,
  removeClassSubjectAction,
  removeEnrollmentAction,
  setClassSubjectTeacherAction,
  setClassStatusAction,
  setEnrollmentStatusAction,
  setSubjectStatusAction,
  updateClassAction,
  updateSubjectAction,
} from '@/features/curriculum/actions';

export interface Option {
  id: string;
  label: string;
}

// ---------------------------------------------------------------------------------------------
// Classes
// ---------------------------------------------------------------------------------------------

interface ClassDefaults {
  academicYearId: string;
  name: string;
  gradeLevel: string;
  section: string;
  room: string;
  capacity: string;
  homeroomTeacherId: string;
}

export function ClassForm({
  years,
  teachers,
  classId,
  defaults,
}: {
  years: Option[];
  teachers: Option[];
  classId?: string;
  defaults: ClassDefaults;
}) {
  const router = useRouter();
  const { form, onSubmit, pending, formError } = useServerForm({
    schema: classSchema,
    defaultValues: defaults,
    action: (values) => (classId ? updateClassAction(classId, values) : createClassAction(values)),
    successMessage: classId ? 'Class saved' : 'Class created',
    onSuccess: (data) => {
      if (!classId && data && typeof data === 'object' && 'id' in data)
        router.push(`/classes/${(data as { id: string }).id}`);
      else router.refresh();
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
      className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
      aria-label={classId ? 'Class details' : 'Create class'}
    >
      <FormError message={formError} className="sm:col-span-2 lg:col-span-3" />
      <Field
        label="Class name"
        htmlFor="className"
        error={errors.name?.message}
        required
        hint="For example 7A or Year 9 Biology"
      >
        <Input {...fieldProps('className', errors.name?.message)} {...register('name')} />
      </Field>
      <Field
        label="Academic year"
        htmlFor="classYear"
        error={errors.academicYearId?.message}
        required
      >
        <Select
          {...fieldProps('classYear', errors.academicYearId?.message)}
          {...register('academicYearId')}
        >
          {years.map((y) => (
            <option key={y.id} value={y.id}>
              {y.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        label="Homeroom teacher"
        htmlFor="classHomeroom"
        error={errors.homeroomTeacherId?.message}
      >
        <Select
          {...fieldProps('classHomeroom', errors.homeroomTeacherId?.message)}
          {...register('homeroomTeacherId')}
        >
          <option value="">Not set</option>
          {teachers.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Grade level" htmlFor="classGrade" error={errors.gradeLevel?.message}>
        <Input
          {...fieldProps('classGrade', errors.gradeLevel?.message)}
          {...register('gradeLevel')}
        />
      </Field>
      <Field label="Section" htmlFor="classSection" error={errors.section?.message}>
        <Input {...fieldProps('classSection', errors.section?.message)} {...register('section')} />
      </Field>
      <Field label="Room" htmlFor="classRoom" error={errors.room?.message}>
        <Input {...fieldProps('classRoom', errors.room?.message)} {...register('room')} />
      </Field>
      <Field
        label="Capacity"
        htmlFor="classCapacity"
        error={errors.capacity?.message}
        hint="Optional"
      >
        <Input
          inputMode="numeric"
          {...fieldProps('classCapacity', errors.capacity?.message)}
          {...register('capacity')}
        />
      </Field>
      <div className="flex items-end justify-end sm:col-span-2 lg:col-span-3">
        <Button type="submit" loading={pending}>
          {classId ? 'Save class' : 'Create class'}
        </Button>
      </div>
    </form>
  );
}

export function ClassStatusButton({ classId, status }: { classId: string; status: string }) {
  const { run, pending } = useActionRunner();
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() =>
        run(() => setClassStatusAction(classId, status === 'active' ? 'archived' : 'active'), {
          success: status === 'active' ? 'Class archived' : 'Class reactivated',
        })
      }
    >
      {status === 'active' ? 'Archive class' : 'Reactivate class'}
    </Button>
  );
}

// ---------------------------------------------------------------------------------------------
// Enrolment
// ---------------------------------------------------------------------------------------------

export function EnrollForm({
  classId,
  candidates,
}: {
  classId: string;
  candidates: { id: string; name: string; number: string | null }[];
}) {
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [filter, setFilter] = React.useState('');
  const { run, pending } = useActionRunner();
  const shown = candidates.filter(
    (c) => !filter || `${c.name} ${c.number ?? ''}`.toLowerCase().includes(filter.toLowerCase()),
  );

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (candidates.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        Every active student is already enrolled in this class.
      </p>
    );
  }

  return (
    <div className="grid gap-3">
      <Field label="Find students" htmlFor="enrollFilter">
        <Input
          id="enrollFilter"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Name or number"
        />
      </Field>
      <ul
        className="max-h-72 divide-y overflow-auto rounded-xl border"
        aria-label="Students not yet in this class"
      >
        {shown.map((c) => (
          <li key={c.id}>
            <label className="hover:bg-accent/40 flex cursor-pointer items-center gap-3 px-3 py-2.5">
              <Checkbox
                checked={selected.has(c.id)}
                onChange={() => toggle(c.id)}
                aria-label={`Select ${c.name}`}
              />
              <span className="min-w-0 flex-1 truncate text-sm">{c.name}</span>
              {c.number && <span className="text-muted-foreground text-xs">{c.number}</span>}
            </label>
          </li>
        ))}
        {shown.length === 0 && (
          <li className="text-muted-foreground px-3 py-4 text-sm">No students match.</li>
        )}
      </ul>
      <div className="flex items-center justify-between gap-3">
        <p className="text-muted-foreground text-sm" aria-live="polite">
          {selected.size} selected
        </p>
        <Button
          disabled={pending || selected.size === 0}
          loading={pending}
          onClick={() =>
            run(() => enrollStudentsAction(classId, [...selected]), {
              success: 'Students enrolled',
              onSuccess: () => setSelected(new Set()),
            })
          }
        >
          Enrol selected
        </Button>
      </div>
    </div>
  );
}

export function EnrollmentRowActions({
  enrollmentId,
  status,
}: {
  enrollmentId: string;
  status: string;
}) {
  const { run, pending } = useActionRunner();
  const [confirm, setConfirm] = React.useState(false);
  return (
    <div className="flex justify-end gap-1">
      {status === 'active' ? (
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() =>
            run(() => setEnrollmentStatusAction(enrollmentId, 'withdrawn'), {
              success: 'Marked as withdrawn',
            })
          }
        >
          Withdraw
        </Button>
      ) : (
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() =>
            run(() => setEnrollmentStatusAction(enrollmentId, 'active'), { success: 'Re-enrolled' })
          }
        >
          Re-enrol
        </Button>
      )}
      <Button
        size="icon"
        variant="ghost"
        aria-label="Remove from class"
        disabled={pending}
        onClick={() => setConfirm(true)}
      >
        <Trash2 />
      </Button>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Remove from this class?"
        description="The enrolment record is deleted. Attendance and grades already recorded are kept. Use Withdraw to keep the enrolment history."
        confirmLabel="Remove"
        destructive
        loading={pending}
        onConfirm={() =>
          run(() => removeEnrollmentAction(enrollmentId), {
            success: 'Removed from class',
            onSuccess: () => setConfirm(false),
          })
        }
      />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Subjects
// ---------------------------------------------------------------------------------------------

interface SubjectDefaults {
  name: string;
  code: string;
  description: string;
  color: string;
  categoryTemplate: string;
}

export function SubjectDialog({
  subjectId,
  defaults,
}: {
  subjectId?: string;
  defaults?: SubjectDefaults;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const blank: SubjectDefaults = {
    name: '',
    code: '',
    description: '',
    color: '#4f46e5',
    categoryTemplate: 'Homework: 20\nQuizzes: 20\nTests: 30\nExams: 30',
  };
  const { form, onSubmit, pending, formError } = useServerForm({
    schema: subjectSchema,
    defaultValues: defaults ?? blank,
    action: (values) =>
      subjectId ? updateSubjectAction(subjectId, values) : createSubjectAction(values),
    successMessage: subjectId ? 'Subject saved' : 'Subject added',
    onSuccess: () => {
      setOpen(false);
      router.refresh();
    },
  });
  const {
    register,
    formState: { errors },
    watch,
  } = form;
  const template = watch('categoryTemplate');
  const parsedTemplate = template.trim() ? parseCategoryTemplate(template) : null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant={subjectId ? 'ghost' : 'default'} size={subjectId ? 'sm' : 'default'}>
          {subjectId ? 'Edit' : 'Add subject'}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{subjectId ? 'Edit subject' : 'Add a subject'}</DialogTitle>
          <DialogDescription>
            Subjects are reused across classes. Category templates copy into a class when you assign
            the subject.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={onSubmit}
          noValidate
          className="grid gap-4"
          aria-label={subjectId ? 'Edit subject' : 'Add subject'}
        >
          <FormError message={formError} />
          <Field label="Name" htmlFor="subName" error={errors.name?.message} required>
            <Input {...fieldProps('subName', errors.name?.message)} {...register('name')} />
          </Field>
          <div className="grid grid-cols-[1fr_auto] gap-4">
            <Field
              label="Code"
              htmlFor="subCode"
              error={errors.code?.message}
              hint="Optional, e.g. MATH7"
            >
              <Input {...fieldProps('subCode', errors.code?.message)} {...register('code')} />
            </Field>
            <Field label="Colour" htmlFor="subColor" error={errors.color?.message}>
              <Input
                type="color"
                className="h-10 w-16 p-1"
                {...fieldProps('subColor', errors.color?.message)}
                {...register('color')}
              />
            </Field>
          </div>
          <Field label="Description" htmlFor="subDesc" error={errors.description?.message}>
            <Textarea
              rows={2}
              {...fieldProps('subDesc', errors.description?.message)}
              {...register('description')}
            />
          </Field>
          <Field
            label="Default categories"
            htmlFor="subTemplate"
            error={errors.categoryTemplate?.message}
            hint={
              parsedTemplate
                ? `${parsedTemplate.length} categories, weights total 100%`
                : 'One "Name: weight" per line. Weights must total 100.'
            }
          >
            <Textarea
              rows={5}
              className="font-mono text-xs"
              {...fieldProps('subTemplate', errors.categoryTemplate?.message)}
              {...register('categoryTemplate')}
            />
          </Field>
          {!parsedTemplate && template.trim() && (
            <p className="text-warning text-xs">
              Check the format of each line and that the weights total 100.
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={pending}>
              Save subject
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function SubjectStatusButton({ subjectId, status }: { subjectId: string; status: string }) {
  const { run, pending } = useActionRunner();
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={pending}
      onClick={() =>
        run(() => setSubjectStatusAction(subjectId, status === 'active' ? 'archived' : 'active'), {
          success: status === 'active' ? 'Subject archived' : 'Subject restored',
        })
      }
    >
      {status === 'active' ? 'Archive' : 'Restore'}
    </Button>
  );
}

// ---------------------------------------------------------------------------------------------
// Class subjects and teachers
// ---------------------------------------------------------------------------------------------

export function AssignSubjectForm({
  classId,
  subjects,
  teachers,
}: {
  classId: string;
  subjects: Option[];
  teachers: Option[];
}) {
  const router = useRouter();
  const { form, onSubmit, pending, formError } = useServerForm({
    schema: assignSubjectSchema,
    defaultValues: { classId, subjectId: subjects[0]?.id ?? '', teacherId: '' },
    action: assignSubjectAction,
    successMessage: 'Subject assigned to class',
    onSuccess: ({ classSubjectId }) => {
      router.push(`/gradebook/${classSubjectId}`);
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
      className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
      aria-label="Assign subject"
    >
      <FormError message={formError} className="sm:col-span-3" />
      <Field label="Subject" htmlFor="assignSubject" error={errors.subjectId?.message} required>
        <Select
          {...fieldProps('assignSubject', errors.subjectId?.message)}
          {...register('subjectId')}
        >
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        label="Teacher"
        htmlFor="assignTeacher"
        error={errors.teacherId?.message}
        hint="You can change this later"
      >
        <Select
          {...fieldProps('assignTeacher', errors.teacherId?.message)}
          {...register('teacherId')}
        >
          <option value="">Not assigned yet</option>
          {teachers.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </Select>
      </Field>
      <Button type="submit" loading={pending} disabled={subjects.length === 0}>
        Assign
      </Button>
    </form>
  );
}

export function TeacherSelect({
  classSubjectId,
  teachers,
  current,
}: {
  classSubjectId: string;
  teachers: Option[];
  current: string;
}) {
  const { run, pending } = useActionRunner();
  return (
    <>
      <label className="sr-only" htmlFor={`teacher-${classSubjectId}`}>
        Teacher
      </label>
      <Select
        id={`teacher-${classSubjectId}`}
        className="h-9 w-56"
        disabled={pending}
        defaultValue={current}
        onChange={(e) =>
          run(() => setClassSubjectTeacherAction(classSubjectId, e.target.value), {
            success: 'Teacher updated',
          })
        }
      >
        <option value="">No teacher</option>
        {teachers.map((t) => (
          <option key={t.id} value={t.id}>
            {t.label}
          </option>
        ))}
      </Select>
    </>
  );
}

export function RemoveClassSubjectButton({
  classSubjectId,
  subject,
}: {
  classSubjectId: string;
  subject: string;
}) {
  const { run, pending } = useActionRunner();
  const [confirm, setConfirm] = React.useState(false);
  return (
    <>
      <Button
        size="icon"
        variant="ghost"
        aria-label={`Remove ${subject} from class`}
        disabled={pending}
        onClick={() => setConfirm(true)}
      >
        <Trash2 />
      </Button>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Remove ${subject} from this class?`}
        description="Only subjects with no assignments or published grades can be removed."
        confirmLabel="Remove subject"
        destructive
        loading={pending}
        onConfirm={() =>
          run(() => removeClassSubjectAction(classSubjectId), {
            success: 'Subject removed',
            onSuccess: () => setConfirm(false),
          })
        }
      />
    </>
  );
}

export function StatusBadge({ status }: { status: string }) {
  return (
    <Badge variant={status === 'active' ? 'success' : 'secondary'} className="capitalize">
      {status}
    </Badge>
  );
}
