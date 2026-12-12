'use client';

import * as React from 'react';
import { useFieldArray } from 'react-hook-form';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Badge } from '@/components/ui/badge';
import { Field, FormError, fieldProps } from '@/components/forms/field';
import { useServerForm } from '@/components/forms/use-server-form';
import { useActionRunner } from '@/components/forms/use-action';
import { categoriesSchema, gradingSettingsSchema } from '@/lib/validations/domain';
import {
  replaceGradingCategoriesAction,
  publishTermGradesAction,
  updateGradingSettingsAction,
} from '@/features/gradebook/actions';
import { formatPercent } from '@/lib/utils';
import type { TermGradeChange } from '@/lib/calculations/grading';

// ---------------------------------------------------------------------------------------------
// Categories and weights
// ---------------------------------------------------------------------------------------------

export function CategoriesEditor({
  classSubjectId,
  categories,
  canEdit,
}: {
  classSubjectId: string;
  categories: { id: string; name: string; weight: number; dropLowest: number }[];
  canEdit: boolean;
}) {
  const { form, onSubmit, pending, formError } = useServerForm({
    schema: categoriesSchema,
    defaultValues: {
      categories: categories.length
        ? categories.map((c) => ({
            id: c.id,
            name: c.name,
            weight: String(c.weight),
            dropLowest: String(c.dropLowest),
          }))
        : [{ name: 'Homework', weight: '100', dropLowest: '0' }],
    },
    action: (values) => replaceGradingCategoriesAction(classSubjectId, values),
    successMessage: 'Categories saved',
  });
  const {
    control,
    register,
    watch,
    formState: { errors },
  } = form;
  const { fields, append, remove } = useFieldArray({ control, name: 'categories' });
  const rows = watch('categories');
  const total = (rows ?? []).reduce((s, r) => s + (Number(r.weight) || 0), 0);
  const balanced = Math.abs(total - 100) < 0.001;
  const rootError = (errors.categories as { root?: { message?: string } } | undefined)?.root
    ?.message;

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4" aria-label="Grading categories">
      <FormError message={formError} />
      <p className="text-muted-foreground text-sm">
        Each category&apos;s weight is its share of the final grade. Work inside a category is
        averaged according to the class&apos;s calculation method. Removing a category that still
        has assignments is refused.
      </p>
      <div className="grid gap-3">
        {fields.map((field, index) => (
          <div
            key={field.id}
            className="grid gap-3 rounded-xl border p-3 sm:grid-cols-[1fr_120px_120px_auto] sm:items-end"
          >
            <input type="hidden" {...register(`categories.${index}.id`)} />
            <Field
              label="Name"
              htmlFor={`cat-name-${index}`}
              error={errors.categories?.[index]?.name?.message}
            >
              <Input
                disabled={!canEdit}
                {...fieldProps(`cat-name-${index}`, errors.categories?.[index]?.name?.message)}
                {...register(`categories.${index}.name`)}
              />
            </Field>
            <Field
              label="Weight %"
              htmlFor={`cat-weight-${index}`}
              error={errors.categories?.[index]?.weight?.message}
            >
              <Input
                inputMode="decimal"
                disabled={!canEdit}
                {...fieldProps(`cat-weight-${index}`, errors.categories?.[index]?.weight?.message)}
                {...register(`categories.${index}.weight`)}
              />
            </Field>
            <Field
              label="Drop lowest"
              htmlFor={`cat-drop-${index}`}
              error={errors.categories?.[index]?.dropLowest?.message}
            >
              <Input
                inputMode="numeric"
                disabled={!canEdit}
                {...fieldProps(
                  `cat-drop-${index}`,
                  errors.categories?.[index]?.dropLowest?.message,
                )}
                {...register(`categories.${index}.dropLowest`)}
              />
            </Field>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Remove category ${index + 1}`}
              disabled={!canEdit || fields.length === 1}
              onClick={() => remove(index)}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
      </div>
      {rootError && (
        <p role="alert" className="text-destructive text-sm">
          {rootError}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm" aria-live="polite">
          <span>Total weight</span>
          <Badge variant={balanced ? 'success' : 'warning'}>{formatPercent(total, 2)}</Badge>
          {!balanced && <span className="text-muted-foreground">must equal 100%</span>}
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={!canEdit}
            onClick={() => append({ name: '', weight: '0', dropLowest: '0' })}
          >
            <Plus /> Add category
          </Button>
          <Button type="submit" loading={pending} disabled={!canEdit}>
            Save categories
          </Button>
        </div>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------------------------
// Calculation settings
// ---------------------------------------------------------------------------------------------

export function GradingSettingsForm({
  classSubjectId,
  defaults,
  scales,
}: {
  classSubjectId: string;
  defaults: {
    calcMethod: 'total_points' | 'average_percent';
    roundingMode: 'half_up' | 'half_even' | 'floor' | 'ceil';
    roundingPrecision: string;
    scaleId: string;
  };
  scales: { id: string; label: string }[];
}) {
  const { form, onSubmit, pending, formError } = useServerForm({
    schema: gradingSettingsSchema,
    defaultValues: defaults,
    action: (values) => updateGradingSettingsAction(classSubjectId, values),
    successMessage:
      'Calculation settings saved. Existing published grades are not changed until you publish again.',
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
      aria-label="Calculation settings"
    >
      <FormError message={formError} className="sm:col-span-2" />
      <Field
        label="Calculation method"
        htmlFor="calcMethod"
        error={errors.calcMethod?.message}
        hint="Total points: earned ÷ possible. Average percent: each item weighted equally."
      >
        <Select
          {...fieldProps('calcMethod', errors.calcMethod?.message)}
          {...register('calcMethod')}
        >
          <option value="total_points">Total points</option>
          <option value="average_percent">Average percent</option>
        </Select>
      </Field>
      <Field label="Rounding" htmlFor="roundingMode" error={errors.roundingMode?.message}>
        <Select
          {...fieldProps('roundingMode', errors.roundingMode?.message)}
          {...register('roundingMode')}
        >
          <option value="half_up">Half up</option>
          <option value="half_even">Half to even</option>
          <option value="floor">Round down</option>
          <option value="ceil">Round up</option>
        </Select>
      </Field>
      <Field
        label="Decimal places"
        htmlFor="roundingPrecision"
        error={errors.roundingPrecision?.message}
      >
        <Select
          {...fieldProps('roundingPrecision', errors.roundingPrecision?.message)}
          {...register('roundingPrecision')}
        >
          {[0, 1, 2, 3, 4].map((p) => (
            <option key={p} value={String(p)}>
              {p}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        label="Letter scale"
        htmlFor="scaleId"
        error={errors.scaleId?.message}
        hint="Leave on the school default unless this subject uses a different scale."
      >
        <Select {...fieldProps('scaleId', errors.scaleId?.message)} {...register('scaleId')}>
          <option value="">School default</option>
          {scales.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </Select>
      </Field>
      <div className="flex justify-end sm:col-span-2">
        <Button type="submit" loading={pending}>
          Save calculation settings
        </Button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------------------------
// Term grades: recalculation preview and publishing
// ---------------------------------------------------------------------------------------------

export interface TermPreviewRow {
  studentId: string;
  name: string;
  percentage: number | null;
  letter: string | null;
}

export function TermPublisher({
  classSubjectId,
  termId,
  termName,
  rows,
  changes,
  lastPublished,
  canPublish,
  publishableCount,
}: {
  classSubjectId: string;
  termId: string;
  termName: string;
  rows: TermPreviewRow[];
  changes: (TermGradeChange & { name: string })[];
  lastPublished: { version: number; publishedAt: string; students: number } | null;
  canPublish: boolean;
  publishableCount: number;
}) {
  const [confirm, setConfirm] = React.useState(false);
  const [note, setNote] = React.useState('');
  const { run, pending } = useActionRunner();
  const changed = changes.filter((c) => c.kind !== 'unchanged');
  const hasPublishable = publishableCount > 0;

  return (
    <div className="grid gap-6">
      <div className="bg-muted/30 grid gap-3 rounded-xl border p-4 text-sm sm:grid-cols-3">
        <div>
          <p className="text-muted-foreground">Term</p>
          <p className="font-medium">{termName}</p>
        </div>
        <div>
          <p className="text-muted-foreground">Last published</p>
          <p className="font-medium">
            {lastPublished
              ? `Version ${lastPublished.version} · ${lastPublished.students} students`
              : 'Not yet published'}
          </p>
        </div>
        <div>
          <p className="text-muted-foreground">Recalculation preview</p>
          <p className="font-medium" aria-live="polite">
            {lastPublished
              ? changed.length
                ? `${changed.length} grade${changed.length === 1 ? '' : 's'} would change`
                : 'No changes from the last publication'
              : 'Publishing creates the first version'}
          </p>
        </div>
      </div>

      {changed.length > 0 && (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <caption className="sr-only">Grades that would change if you publish now</caption>
            <thead className="bg-muted text-left text-xs">
              <tr>
                <th scope="col" className="px-3 py-2 font-semibold">
                  Student
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  Currently published
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  Would become
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  Change
                </th>
              </tr>
            </thead>
            <tbody>
              {changed.map((c) => (
                <tr key={c.studentId} className="border-t">
                  <td className="px-3 py-2">{c.name}</td>
                  <td className="px-3 py-2 tabular-nums">
                    {c.before
                      ? `${formatPercent(c.before.percentage)} ${c.before.letter ?? ''}`.trim()
                      : 'Not published'}
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    {`${formatPercent(c.after.percentage)} ${c.after.letter ?? ''}`.trim()}
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    {c.delta === null
                      ? c.kind === 'new'
                        ? 'New'
                        : '—'
                      : `${c.delta > 0 ? '+' : ''}${c.delta.toFixed(2)} pts`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-sm">
          <caption className="sr-only">Live term grades for this class</caption>
          <thead className="bg-muted text-left text-xs">
            <tr>
              <th scope="col" className="px-3 py-2 font-semibold">
                Student
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Percentage
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Letter
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.studentId} className="border-t">
                <td className="px-3 py-2">{r.name}</td>
                <td className="px-3 py-2 tabular-nums">
                  {r.percentage === null ? (
                    <span className="text-muted-foreground">No graded work</span>
                  ) : (
                    formatPercent(r.percentage)
                  )}
                </td>
                <td className="px-3 py-2">{r.letter ?? '—'}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={3} className="text-muted-foreground px-3 py-6 text-center">
                  No active students in this class.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-muted-foreground max-w-xl text-sm">
          Publishing shows these grades to students and keeps every earlier version in the history.
          Only published assignments in this term count.
        </p>
        <Button
          onClick={() => setConfirm(true)}
          disabled={!canPublish || !hasPublishable || !termId}
          loading={pending}
        >
          Publish term grades
        </Button>
      </div>

      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Publish ${termName} grades?`}
        description={`${publishableCount} students will be able to see these grades. The previous version stays in the history. ${changed.length} grade${changed.length === 1 ? '' : 's'} differ from the last published version.`}
        confirmLabel="Publish grades"
        loading={pending}
        onConfirm={() =>
          run(() => publishTermGradesAction(classSubjectId, termId, note), {
            success: 'Term grades published',
            onSuccess: () => {
              setConfirm(false);
              setNote('');
            },
          })
        }
      >
        <Field label="Note for the record (optional)" htmlFor="termNote" className="mt-3">
          <Textarea
            id="termNote"
            rows={2}
            value={note}
            maxLength={500}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
      </ConfirmDialog>
    </div>
  );
}
