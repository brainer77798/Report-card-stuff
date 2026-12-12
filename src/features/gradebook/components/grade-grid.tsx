'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/misc';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Field, FormError, fieldProps } from '@/components/forms/field';
import { useServerForm } from '@/components/forms/use-server-form';
import { useActionRunner } from '@/components/forms/use-action';
import { correctionSchema, commentSchema } from '@/lib/validations/domain';
import { formatDateTime, formatPercent } from '@/lib/utils';
import {
  correctGradeAction,
  getGradeHistoryAction,
  publishAssignmentResultsAction,
  saveGradeCommentAction,
  saveResultAction,
  setAssignmentStatusAction,
  unpublishAssignmentResultsAction,
  type HistoryEntry,
} from '@/features/gradebook/actions';

export interface GridStudent {
  id: string;
  name: string;
  number: string | null;
  overall: number | null;
  letter: string | null;
}

export interface GridAssignment {
  id: string;
  title: string;
  maxPoints: number;
  categoryName: string;
  categoryColor: string;
  status: 'draft' | 'published' | 'archived';
  hasPublishedResults: boolean;
  allowExtraCredit: boolean;
  dueLabel: string | null;
}

export interface GridCell {
  resultId: string | null;
  score: number | null;
  status: 'pending' | 'graded' | 'missing' | 'excused';
  isLate: boolean;
  isPublished: boolean;
  commentCount: number;
}

export const cellKey = (assignmentId: string, studentId: string) => `${assignmentId}|${studentId}`;

type SaveState =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved'; at: string }
  | { kind: 'error'; message: string };

const STATUS_LABEL: Record<GridCell['status'], string> = {
  pending: '—',
  graded: 'Graded',
  missing: 'Missing',
  excused: 'Excused',
};

export function GradeGrid({
  canEdit,
  canPublish,
  students,
  assignments,
  cells,
  timeZone,
}: {
  canEdit: boolean;
  canPublish: boolean;
  students: GridStudent[];
  assignments: GridAssignment[];
  cells: Record<string, GridCell>;
  timeZone: string;
}) {
  const [save, setSave] = React.useState<SaveState>({ kind: 'idle' });
  const router = useRouter();
  const [detail, setDetail] = React.useState<{
    assignment: GridAssignment;
    student: GridStudent;
  } | null>(null);

  if (students.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        No active students are enrolled in this class yet. Enrol students from the class page.
      </p>
    );
  }
  if (assignments.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        No assignments yet. Create one from the Assignments page, then enter grades here.
      </p>
    );
  }

  return (
    <div className="grid gap-3">
      <p className="text-muted-foreground text-xs" aria-live="polite">
        {save.kind === 'saving' && 'Saving…'}
        {save.kind === 'saved' && `All changes saved at ${formatDateTime(save.at, timeZone)}`}
        {save.kind === 'error' && <span className="text-destructive">{save.message}</span>}
        {save.kind === 'idle' &&
          'Changes save automatically when you leave a cell. Published grades are changed through Details → Correct grade.'}
      </p>
      <div className="max-h-[70vh] overflow-auto rounded-xl border">
        <table className="w-max min-w-full border-separate border-spacing-0 text-sm">
          <caption className="sr-only">Grades for each student and assignment</caption>
          <thead className="bg-muted sticky top-0 z-20">
            <tr>
              <th
                scope="col"
                className="bg-muted sticky left-0 z-30 min-w-[200px] px-3 py-2 text-left text-xs font-semibold"
              >
                Student
              </th>
              <th scope="col" className="min-w-[90px] px-3 py-2 text-left text-xs font-semibold">
                Overall
              </th>
              {assignments.map((a) => (
                <th
                  key={a.id}
                  scope="col"
                  className="min-w-[200px] border-l px-3 py-2 text-left align-top"
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className="size-2 rounded-full"
                      style={{ background: a.categoryColor }}
                      aria-hidden
                    />
                    <span className="max-w-[160px] truncate font-semibold">{a.title}</span>
                  </div>
                  <p className="text-muted-foreground mt-0.5 text-[11px] font-normal">
                    {a.categoryName} · out of {a.maxPoints}
                    {a.dueLabel ? ` · due ${a.dueLabel}` : ''}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1">
                    <Badge
                      variant={a.status === 'published' ? 'success' : 'secondary'}
                      className="capitalize"
                    >
                      {a.status}
                    </Badge>
                    {a.hasPublishedResults && <Badge variant="success">Grades visible</Badge>}
                  </div>
                  {canPublish && <AssignmentPublishControls assignment={a} />}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {students.map((s) => (
              <tr key={s.id} className="group">
                <th
                  scope="row"
                  className="bg-card group-hover:bg-accent/40 sticky left-0 z-10 min-w-[200px] border-t px-3 py-2 text-left font-medium"
                >
                  <span className="block truncate">{s.name}</span>
                  {s.number && (
                    <span className="text-muted-foreground block text-[11px] font-normal">
                      {s.number}
                    </span>
                  )}
                </th>
                <td className="border-t px-3 py-2 align-top">
                  {s.overall === null ? (
                    <span className="text-muted-foreground">—</span>
                  ) : (
                    <span className="font-semibold tabular-nums">
                      {formatPercent(s.overall)}
                      {s.letter && (
                        <span className="text-muted-foreground ml-1 text-xs font-normal">
                          {s.letter}
                        </span>
                      )}
                    </span>
                  )}
                </td>
                {assignments.map((a) => {
                  const cell = cells[cellKey(a.id, s.id)] ?? {
                    resultId: null,
                    score: null,
                    status: 'pending' as const,
                    isLate: false,
                    isPublished: false,
                    commentCount: 0,
                  };
                  return (
                    <td key={a.id} className="border-t border-l px-2 py-1.5 align-top">
                      <GradeCell
                        key={`${cell.resultId}-${cell.score}-${cell.status}-${cell.isLate}`}
                        assignment={a}
                        student={s}
                        cell={cell}
                        canEdit={canEdit}
                        onSaveState={setSave}
                        onRefresh={() => router.refresh()}
                        onDetails={() => setDetail({ assignment: a, student: s })}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {detail && (
        <GradeDetailDialog
          key={`${detail.assignment.id}-${detail.student.id}`}
          assignment={detail.assignment}
          student={detail.student}
          cell={cells[cellKey(detail.assignment.id, detail.student.id)] ?? null}
          canEdit={canEdit}
          onClose={() => setDetail(null)}
        />
      )}
    </div>
  );
}

function GradeCell({
  assignment,
  student,
  cell,
  canEdit,
  onSaveState,
  onRefresh,
  onDetails,
}: {
  assignment: GridAssignment;
  student: GridStudent;
  cell: GridCell;
  canEdit: boolean;
  onSaveState: (s: SaveState) => void;
  onRefresh: () => void;
  onDetails: () => void;
}) {
  const [score, setScore] = React.useState(cell.score === null ? '' : String(cell.score));
  const [status, setStatus] = React.useState<GridCell['status']>(cell.status);
  const locked = !canEdit || cell.isPublished;
  const label = `${student.name}, ${assignment.title}`;

  const persist = async (nextScore: string, nextStatus: GridCell['status']) => {
    if (nextStatus === 'graded' && nextScore.trim() === '') {
      onSaveState({
        kind: 'error',
        message: `Enter a score for ${student.name} on ${assignment.title}, or choose another status.`,
      });
      return;
    }
    onSaveState({ kind: 'saving' });
    let result;
    try {
      result = await saveResultAction({
        assignmentId: assignment.id,
        studentId: student.id,
        score: nextStatus === 'graded' ? nextScore.trim() : '',
        status: nextStatus,
        isLate: cell.isLate,
      });
    } catch {
      onSaveState({
        kind: 'error',
        message: 'Not saved: we could not reach the server. Your entry is still here; try again.',
      });
      return;
    }
    if (!result.ok) {
      onSaveState({ kind: 'error', message: `Not saved for ${label}: ${result.error}` });
      return;
    }
    onSaveState({ kind: 'saved', at: new Date().toISOString() });
    onRefresh();
  };

  return (
    <div className="grid gap-1">
      <div className="flex items-center gap-1">
        <label className="sr-only" htmlFor={`score-${assignment.id}-${student.id}`}>
          Score for {label}, out of {assignment.maxPoints}
        </label>
        <Input
          id={`score-${assignment.id}-${student.id}`}
          inputMode="decimal"
          className="h-8 w-20 px-2 text-right tabular-nums"
          value={score}
          disabled={locked || status !== 'graded'}
          placeholder={status === 'graded' ? '0' : ''}
          aria-describedby={cell.isPublished ? `pub-${assignment.id}-${student.id}` : undefined}
          onChange={(e) => setScore(e.target.value.replace(/[^\d.]/g, ''))}
          onBlur={() => {
            if (locked || status !== 'graded') return;
            if (score === (cell.score === null ? '' : String(cell.score))) return;
            void persist(score, 'graded');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
        />
        <span className="text-muted-foreground text-xs" aria-hidden>
          /{assignment.maxPoints}
        </span>
        <label className="sr-only" htmlFor={`status-${assignment.id}-${student.id}`}>
          Status for {label}
        </label>
        <Select
          id={`status-${assignment.id}-${student.id}`}
          className="h-8 w-[104px] px-2 text-xs"
          value={status}
          disabled={locked}
          onChange={(e) => {
            const next = e.target.value as GridCell['status'];
            setStatus(next);
            if (next !== 'graded') {
              setScore('');
              void persist('', next);
            } else if (score.trim()) {
              void persist(score, 'graded');
            }
          }}
        >
          {(Object.keys(STATUS_LABEL) as GridCell['status'][]).map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </Select>
        <Button
          size="sm"
          variant="ghost"
          className="h-8 px-2 text-xs"
          onClick={onDetails}
          aria-label={`Details for ${label}`}
        >
          …
        </Button>
      </div>
      <div className="text-muted-foreground flex flex-wrap gap-1 text-[11px]">
        {cell.isPublished && (
          <span id={`pub-${assignment.id}-${student.id}`} className="text-success">
            Published
          </span>
        )}
        {cell.isLate && <span className="text-warning">Late</span>}
        {cell.commentCount > 0 && (
          <span>
            {cell.commentCount} comment{cell.commentCount === 1 ? '' : 's'}
          </span>
        )}
      </div>
    </div>
  );
}

function AssignmentPublishControls({ assignment }: { assignment: GridAssignment }) {
  const { run, pending } = useActionRunner();
  const [confirm, setConfirm] = React.useState(false);
  return (
    <div className="mt-2 flex flex-wrap gap-1">
      {assignment.status === 'draft' && (
        <Button
          size="sm"
          variant="outline"
          className="h-7 px-2 text-xs"
          disabled={pending}
          onClick={() =>
            run(() => setAssignmentStatusAction(assignment.id, 'published'), {
              success: 'Assignment published to students',
            })
          }
        >
          <Send /> Publish work
        </Button>
      )}
      {assignment.status === 'published' && !assignment.hasPublishedResults && (
        <Button
          size="sm"
          variant="outline"
          className="h-7 px-2 text-xs"
          disabled={pending}
          onClick={() =>
            run(() => publishAssignmentResultsAction(assignment.id), {
              success: 'Grades published to students',
            })
          }
        >
          <Eye /> Publish grades
        </Button>
      )}
      {assignment.hasPublishedResults && (
        <>
          <Button
            size="sm"
            variant="outline"
            className="h-7 px-2 text-xs"
            disabled={pending}
            onClick={() => setConfirm(true)}
          >
            <EyeOff /> Hide grades
          </Button>
          <ConfirmDialog
            open={confirm}
            onOpenChange={setConfirm}
            title={`Hide grades for ${assignment.title}?`}
            description="Students will stop seeing these grades until you publish them again. Nothing is deleted and the change is recorded."
            confirmLabel="Hide grades"
            destructive
            loading={pending}
            onConfirm={() =>
              run(() => unpublishAssignmentResultsAction(assignment.id), {
                success: 'Grades hidden from students',
                onSuccess: () => setConfirm(false),
              })
            }
          />
        </>
      )}
    </div>
  );
}

function GradeDetailDialog({
  assignment,
  student,
  cell,
  canEdit,
  onClose,
}: {
  assignment: GridAssignment;
  student: GridStudent;
  cell: GridCell | null;
  canEdit: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [history, setHistory] = React.useState<HistoryEntry[] | null>(null);
  const [historyError, setHistoryError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    getGradeHistoryAction(assignment.id, student.id).then((res) => {
      if (cancelled) return;
      if (res.ok) setHistory(res.data);
      else setHistoryError(res.error);
    });
    return () => {
      cancelled = true;
    };
  }, [assignment.id, student.id]);

  const correction = useServerForm({
    schema: correctionSchema,
    defaultValues: {
      assignmentId: assignment.id,
      studentId: student.id,
      score: cell?.score === null || cell?.score === undefined ? '' : String(cell.score),
      status: cell?.status ?? 'pending',
      isLate: cell?.isLate ?? false,
      reason: '',
    },
    action: correctGradeAction,
    successMessage: 'Correction saved and recorded in history',
    onSuccess: () => {
      router.refresh();
      onClose();
    },
  });

  const comment = useServerForm({
    schema: commentSchema,
    defaultValues: { resultId: cell?.resultId ?? '', body: '', visibleToStudent: true },
    action: saveGradeCommentAction,
    successMessage: 'Comment saved',
    resetOnSuccess: true,
    onSuccess: () => router.refresh(),
  });

  const lateRun = useActionRunner();
  const hasResult = !!cell?.resultId;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{student.name}</DialogTitle>
          <DialogDescription>
            {assignment.title} · out of {assignment.maxPoints}
            {assignment.allowExtraCredit ? ' (extra credit allowed)' : ''}
          </DialogDescription>
        </DialogHeader>

        <div className="grid max-h-[60vh] gap-6 overflow-y-auto pr-1">
          <section aria-labelledby="late-heading" className="grid gap-2">
            <h3 id="late-heading" className="text-sm font-semibold">
              Timing
            </h3>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={cell?.isLate ?? false}
                disabled={!canEdit || !hasResult || cell?.isPublished}
                onChange={(e) =>
                  lateRun.run(
                    () =>
                      saveResultAction({
                        assignmentId: assignment.id,
                        studentId: student.id,
                        score:
                          cell?.score === null || cell?.score === undefined
                            ? ''
                            : String(cell.score),
                        status: cell?.status ?? 'pending',
                        isLate: e.target.checked,
                      }),
                    { success: 'Saved' },
                  )
                }
              />
              Submitted late
            </label>
            {!hasResult && (
              <p className="text-muted-foreground text-xs">
                Enter a score or status for this student first.
              </p>
            )}
            {cell?.isPublished && (
              <p className="text-muted-foreground text-xs">
                Published. Use the correction form below to change it.
              </p>
            )}
          </section>

          <section aria-labelledby="comment-heading" className="grid gap-2">
            <h3 id="comment-heading" className="text-sm font-semibold">
              Feedback
            </h3>
            <form
              onSubmit={comment.onSubmit}
              noValidate
              className="grid gap-3"
              aria-label="Add feedback"
            >
              <FormError message={comment.formError} />
              <Field
                label="Comment"
                htmlFor="gradeComment"
                error={comment.form.formState.errors.body?.message}
              >
                <Textarea
                  rows={3}
                  disabled={!canEdit || !hasResult}
                  {...fieldProps('gradeComment', comment.form.formState.errors.body?.message)}
                  {...comment.form.register('body')}
                />
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  disabled={!canEdit || !hasResult}
                  {...comment.form.register('visibleToStudent')}
                />
                Visible to the student
              </label>
              <div className="flex justify-end">
                <Button
                  type="submit"
                  size="sm"
                  loading={comment.pending}
                  disabled={!canEdit || !hasResult}
                >
                  Add comment
                </Button>
              </div>
            </form>
          </section>

          {cell?.isPublished && canEdit && (
            <section
              aria-labelledby="correct-heading"
              className="border-warning/40 bg-warning/5 grid gap-3 rounded-xl border p-4"
            >
              <h3 id="correct-heading" className="text-sm font-semibold">
                Correct published grade
              </h3>
              <p className="text-muted-foreground text-xs">
                The student sees the corrected grade and a notification. The reason is stored
                permanently in the grade history.
              </p>
              <form
                onSubmit={correction.onSubmit}
                noValidate
                className="grid gap-3 sm:grid-cols-3"
                aria-label="Correct grade"
              >
                <FormError message={correction.formError} className="sm:col-span-3" />
                <Field
                  label="New score"
                  htmlFor="corrScore"
                  error={correction.form.formState.errors.score?.message}
                >
                  <Input
                    inputMode="decimal"
                    {...fieldProps('corrScore', correction.form.formState.errors.score?.message)}
                    {...correction.form.register('score')}
                  />
                </Field>
                <Field
                  label="Status"
                  htmlFor="corrStatus"
                  error={correction.form.formState.errors.status?.message}
                >
                  <Select id="corrStatus" {...correction.form.register('status')}>
                    <option value="graded">Graded</option>
                    <option value="missing">Missing</option>
                    <option value="excused">Excused</option>
                    <option value="pending">Pending</option>
                  </Select>
                </Field>
                <label className="flex items-end gap-2 pb-2 text-sm">
                  <Checkbox {...correction.form.register('isLate')} />
                  Late
                </label>
                <Field
                  label="Reason for the change"
                  htmlFor="corrReason"
                  error={correction.form.formState.errors.reason?.message}
                  className="sm:col-span-3"
                >
                  <Input
                    placeholder="For example: marking error on question 4"
                    {...fieldProps('corrReason', correction.form.formState.errors.reason?.message)}
                    {...correction.form.register('reason')}
                  />
                </Field>
                <div className="flex justify-end sm:col-span-3">
                  <Button type="submit" loading={correction.pending}>
                    Save correction
                  </Button>
                </div>
              </form>
            </section>
          )}

          <section aria-labelledby="history-heading" className="grid gap-2">
            <h3 id="history-heading" className="text-sm font-semibold">
              History
            </h3>
            {historyError && <p className="text-destructive text-sm">{historyError}</p>}
            {!history && !historyError && (
              <p className="text-muted-foreground text-sm">Loading history…</p>
            )}
            {history && history.length === 0 && (
              <p className="text-muted-foreground text-sm">No changes recorded yet.</p>
            )}
            {history && history.length > 0 && (
              <ol className="grid gap-2 text-sm">
                {history.map((h) => (
                  <li key={h.id} className="rounded-lg border p-3">
                    <p className="font-medium capitalize">{h.changeType.replace('_', ' ')}</p>
                    <p className="text-muted-foreground text-xs">{formatDateTime(h.changedAt)}</p>
                    <p className="mt-1 text-xs">
                      {h.oldScore !== null || h.newScore !== null
                        ? `Score ${h.oldScore ?? '—'} → ${h.newScore ?? '—'}`
                        : null}
                      {h.oldStatus !== h.newStatus
                        ? ` · Status ${h.oldStatus ?? '—'} → ${h.newStatus ?? '—'}`
                        : ''}
                    </p>
                    {h.reason && (
                      <p className="text-muted-foreground mt-1 text-xs">Reason: {h.reason}</p>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
