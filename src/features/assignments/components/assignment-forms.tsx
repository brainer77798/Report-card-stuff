'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { FileDown, Paperclip, Plus, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/misc';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Field, FormError, fieldProps } from '@/components/forms/field';
import { useServerForm } from '@/components/forms/use-server-form';
import { useActionRunner } from '@/components/forms/use-action';
import { createClient as createBrowserSupabase } from '@/lib/supabase/client';
import { assignmentSchema } from '@/lib/validations/domain';
import { formatBytes } from '@/lib/format';
import {
  createAssignmentAction,
  deleteAttachmentAction,
  recordAttachmentAction,
  setProgressAction,
  updateAssignmentAction,
} from '@/features/assignments/actions';
import {
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_MIME_TYPES,
  PROGRESS_LABEL,
  PROGRESS_VALUES,
  storageFileName,
  type ProgressValue,
} from '@/features/assignments/constants';

export interface ClassSubjectOption {
  id: string;
  label: string;
}
export interface CategoryOption {
  id: string;
  name: string;
  classSubjectId: string;
}
export interface TermOption {
  id: string;
  name: string;
}

export interface AssignmentDefaults {
  classSubjectId: string;
  kind: 'assignment' | 'assessment';
  title: string;
  description: string;
  dueDate: string;
  dueTime: string;
  maxPoints: string;
  weight: string;
  categoryId: string;
  termId: string;
  allowExtraCredit: boolean;
  allowSubmissions: boolean;
  status: 'draft' | 'published' | 'archived';
}

export const BLANK_ASSIGNMENT: AssignmentDefaults = {
  classSubjectId: '',
  kind: 'assignment',
  title: '',
  description: '',
  dueDate: '',
  dueTime: '',
  maxPoints: '100',
  weight: '1',
  categoryId: '',
  termId: '',
  allowExtraCredit: false,
  allowSubmissions: false,
  status: 'draft',
};

export function AssignmentForm({
  assignmentId,
  defaults,
  classSubjects,
  categories,
  terms,
  onDone,
}: {
  assignmentId?: string;
  defaults: AssignmentDefaults;
  classSubjects: ClassSubjectOption[];
  categories: CategoryOption[];
  terms: TermOption[];
  onDone?: (id: string) => void;
}) {
  const router = useRouter();
  const editing = !!assignmentId;
  const { form, onSubmit, pending, formError } = useServerForm({
    schema: assignmentSchema,
    defaultValues: defaults,
    action: (values) =>
      assignmentId ? updateAssignmentAction(assignmentId, values) : createAssignmentAction(values),
    successMessage: editing ? 'Assignment saved' : 'Assignment created',
    onSuccess: (data) => {
      router.refresh();
      onDone?.(data.id);
      if (!editing) router.push(`/assignments/${data.id}`);
    },
  });
  const {
    register,
    watch,
    formState: { errors },
  } = form;
  const selectedClassSubject = watch('classSubjectId');
  const categoryOptions = categories.filter((c) => c.classSubjectId === selectedClassSubject);

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="grid gap-4 sm:grid-cols-2"
      aria-label={editing ? 'Edit assignment' : 'New assignment'}
    >
      <FormError message={formError} className="sm:col-span-2" />
      <Field
        label="Class and subject"
        htmlFor="classSubjectId"
        error={errors.classSubjectId?.message}
        className="sm:col-span-2"
      >
        <Select
          disabled={editing}
          {...fieldProps('classSubjectId', errors.classSubjectId?.message)}
          {...register('classSubjectId')}
        >
          <option value="">Choose…</option>
          {classSubjects.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Title" htmlFor="title" error={errors.title?.message} className="sm:col-span-2">
        <Input {...fieldProps('title', errors.title?.message)} {...register('title')} />
      </Field>
      <Field label="Type" htmlFor="kind" error={errors.kind?.message}>
        <Select {...fieldProps('kind', errors.kind?.message)} {...register('kind')}>
          <option value="assignment">Assignment</option>
          <option value="assessment">Assessment (test, exam, quiz)</option>
        </Select>
      </Field>
      <Field
        label="Status"
        htmlFor="status"
        error={errors.status?.message}
        hint="Drafts are visible only to staff."
      >
        <Select {...fieldProps('status', errors.status?.message)} {...register('status')}>
          <option value="draft">Draft</option>
          <option value="published">Published to students</option>
          <option value="archived">Archived</option>
        </Select>
      </Field>
      <Field
        label="Due date"
        htmlFor="dueDate"
        error={errors.dueDate?.message}
        hint="Interpreted in the school's timezone."
      >
        <Input
          type="date"
          {...fieldProps('dueDate', errors.dueDate?.message)}
          {...register('dueDate')}
        />
      </Field>
      <Field
        label="Due time"
        htmlFor="dueTime"
        error={errors.dueTime?.message}
        hint="Leave empty for the end of the day."
      >
        <Input
          type="time"
          {...fieldProps('dueTime', errors.dueTime?.message)}
          {...register('dueTime')}
        />
      </Field>
      <Field label="Maximum points" htmlFor="maxPoints" error={errors.maxPoints?.message}>
        <Input
          inputMode="decimal"
          {...fieldProps('maxPoints', errors.maxPoints?.message)}
          {...register('maxPoints')}
        />
      </Field>
      <Field
        label="Weight inside its category"
        htmlFor="weight"
        error={errors.weight?.message}
        hint="1 is normal. 2 counts double."
      >
        <Input
          inputMode="decimal"
          {...fieldProps('weight', errors.weight?.message)}
          {...register('weight')}
        />
      </Field>
      <Field label="Category" htmlFor="categoryId" error={errors.categoryId?.message}>
        <Select
          {...fieldProps('categoryId', errors.categoryId?.message)}
          {...register('categoryId')}
        >
          <option value="">No category</option>
          {categoryOptions.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Term" htmlFor="termId" error={errors.termId?.message}>
        <Select {...fieldProps('termId', errors.termId?.message)} {...register('termId')}>
          <option value="">No term</option>
          {terms.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        label="Description"
        htmlFor="description"
        error={errors.description?.message}
        className="sm:col-span-2"
      >
        <Textarea
          rows={4}
          {...fieldProps('description', errors.description?.message)}
          {...register('description')}
        />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox {...register('allowExtraCredit')} />
        Allow extra credit (scores up to 3× the maximum)
      </label>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox {...register('allowSubmissions')} />
        Students can mark work as submitted
      </label>
      <div className="flex justify-end gap-2 sm:col-span-2">
        <Button type="submit" loading={pending}>
          {editing ? 'Save assignment' : 'Create assignment'}
        </Button>
      </div>
    </form>
  );
}

export function AssignmentDialog(props: {
  classSubjects: ClassSubjectOption[];
  categories: CategoryOption[];
  terms: TermOption[];
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={props.classSubjects.length === 0}>
        <Plus /> New assignment
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>New assignment</DialogTitle>
            <DialogDescription>
              Drafts stay hidden from students until you publish them.
            </DialogDescription>
          </DialogHeader>
          <AssignmentForm
            defaults={{ ...BLANK_ASSIGNMENT, classSubjectId: props.classSubjects[0]?.id ?? '' }}
            classSubjects={props.classSubjects}
            categories={props.categories}
            terms={props.terms}
            onDone={() => setOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}

export interface AttachmentView {
  id: string;
  fileName: string;
  sizeBytes: number;
  url: string | null;
}

export function AttachmentPanel({
  schoolId,
  assignmentId,
  attachments,
  canManage,
}: {
  schoolId: string;
  assignmentId: string;
  attachments: AttachmentView[];
  canManage: boolean;
}) {
  const router = useRouter();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = React.useState(false);
  const [deleting, setDeleting] = React.useState<AttachmentView | null>(null);
  const { run, pending } = useActionRunner();

  const upload = async (file: File) => {
    if (file.size <= 0) return toast.error('That file is empty.');
    if (file.size > ATTACHMENT_MAX_BYTES) return toast.error('Files can be up to 10 MB.');
    if (!(ATTACHMENT_MIME_TYPES as readonly string[]).includes(file.type))
      return toast.error(
        'This file type is not allowed. Use PDF, Word, Excel, PowerPoint, text, CSV or an image.',
      );
    setUploading(true);
    try {
      const supabase = createBrowserSupabase();
      const path = `${schoolId}/${assignmentId}/${crypto.randomUUID()}-${storageFileName(file.name)}`;
      const { error } = await supabase.storage
        .from('assignment-attachments')
        .upload(path, file, { contentType: file.type, upsert: false });
      if (error) {
        toast.error('The file could not be uploaded. Check your connection and try again.');
        return;
      }
      const res = await recordAttachmentAction({
        assignmentId,
        path,
        fileName: file.name.slice(0, 200),
        mimeType: file.type,
        size: file.size,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success('Attachment added');
      router.refresh();
    } catch {
      toast.error('We could not reach the server. Your file was not uploaded.');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <section aria-labelledby="attachments-heading" className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="attachments-heading" className="text-sm font-semibold">
          Attachments
        </h2>
        {canManage && (
          <div className="flex items-center gap-2">
            <label htmlFor="attachment-file" className="sr-only">
              Choose a file to attach
            </label>
            <input
              id="attachment-file"
              ref={inputRef}
              type="file"
              accept={ATTACHMENT_MIME_TYPES.join(',')}
              className="file:bg-muted max-w-[260px] text-sm file:mr-3 file:rounded-md file:border-0 file:px-3 file:py-1.5 file:text-sm"
              disabled={uploading}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void upload(file);
              }}
            />
            {uploading && (
              <span className="text-muted-foreground text-xs" aria-live="polite">
                <Upload className="inline size-3.5" /> Uploading…
              </span>
            )}
          </div>
        )}
      </div>
      {attachments.length === 0 ? (
        <p className="text-muted-foreground text-sm">No files attached.</p>
      ) : (
        <ul className="grid gap-2">
          {attachments.map((a) => (
            <li
              key={a.id}
              className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Paperclip className="text-muted-foreground size-4 shrink-0" aria-hidden />
                <span className="truncate">{a.fileName}</span>
                <span className="text-muted-foreground shrink-0 text-xs">
                  {formatBytes(a.sizeBytes)}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1">
                {a.url ? (
                  <Button asChild variant="ghost" size="sm">
                    <a href={a.url} target="_blank" rel="noopener noreferrer">
                      <FileDown /> Open
                    </a>
                  </Button>
                ) : (
                  <span className="text-muted-foreground text-xs">Unavailable</span>
                )}
                {canManage && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete ${a.fileName}`}
                    disabled={pending}
                    onClick={() => setDeleting(a)}
                  >
                    <Trash2 />
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {deleting && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setDeleting(null)}
          title={`Delete ${deleting.fileName}?`}
          description="The file is removed for everyone. This cannot be undone."
          confirmLabel="Delete file"
          destructive
          loading={pending}
          onConfirm={() =>
            run(() => deleteAttachmentAction(deleting.id), {
              success: 'Attachment deleted',
              onSuccess: () => setDeleting(null),
            })
          }
        />
      )}
    </section>
  );
}

export function ProgressControl({
  assignmentId,
  current,
  allowSubmissions,
}: {
  assignmentId: string;
  current: ProgressValue;
  allowSubmissions: boolean;
}) {
  const { run, pending } = useActionRunner();
  const options = PROGRESS_VALUES.filter((v) => v !== 'submitted' || allowSubmissions);
  return (
    <div className="grid gap-2">
      <p className="text-sm font-medium" id="progress-label">
        Your progress
      </p>
      <div className="flex flex-wrap gap-2" role="group" aria-labelledby="progress-label">
        {options.map((v) => (
          <Button
            key={v}
            size="sm"
            variant={current === v ? 'default' : 'outline'}
            aria-pressed={current === v}
            disabled={pending}
            onClick={() =>
              run(() => setProgressAction(assignmentId, v), {
                success: `Marked as ${PROGRESS_LABEL[v].toLowerCase()}`,
              })
            }
          >
            {PROGRESS_LABEL[v]}
          </Button>
        ))}
      </div>
    </div>
  );
}
