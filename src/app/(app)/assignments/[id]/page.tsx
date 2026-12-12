import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, BookOpenCheck } from 'lucide-react';
import { requireContext } from '@/lib/auth/session';
import { can } from '@/lib/permissions';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validations/common';
import { utcIsoToZoned } from '@/lib/calculations/dates';
import { formatDateTime } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/feedback';
import {
  AssignmentForm,
  AttachmentPanel,
  ProgressControl,
  type AttachmentView,
  type CategoryOption,
  type ClassSubjectOption,
  type TermOption,
} from '@/features/assignments/components/assignment-forms';
import { PROGRESS_LABEL, type ProgressValue } from '@/features/assignments/constants';

export const metadata = { title: 'Assignment' };

const SIGNED_URL_SECONDS = 300;

export default async function AssignmentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) notFound();
  const ctx = await requireContext({ allow: ['school_admin', 'teacher', 'student'] });
  const supabase = await createClient();
  const sid = ctx.school!.schoolId;
  const isStaff = ctx.roles.includes('teacher') || ctx.roles.includes('school_admin');

  const { data: a } = await supabase
    .from('assignments')
    .select('*, class_subjects(id, classes(name), subjects(name))')
    .eq('id', parsed.data)
    .eq('school_id', sid)
    .maybeSingle();
  // Students get nothing back for unpublished or unrelated work, so the same 404 covers both cases.
  if (!a) notFound();

  const [{ data: school }, { data: attachmentRows }] = await Promise.all([
    supabase.from('schools').select('timezone').eq('id', sid).maybeSingle(),
    supabase
      .from('assignment_attachments')
      .select('id, file_name, size_bytes, storage_path')
      .eq('assignment_id', a.id)
      .order('created_at'),
  ]);
  const timeZone = school?.timezone ?? 'UTC';

  // Signed URLs are created per request and expire quickly. Storage policies decide who may read each object.
  const attachments: AttachmentView[] = await Promise.all(
    (attachmentRows ?? []).map(async (row) => {
      const { data: signed } = await supabase.storage
        .from('assignment-attachments')
        .createSignedUrl(row.storage_path, SIGNED_URL_SECONDS);
      return {
        id: row.id,
        fileName: row.file_name,
        sizeBytes: Number(row.size_bytes),
        url: signed?.signedUrl ?? null,
      };
    }),
  );

  const cs = a.class_subjects as unknown as {
    id: string;
    classes: { name: string } | null;
    subjects: { name: string } | null;
  } | null;
  const classSubjectLabel = `${cs?.classes?.name ?? 'Class'} · ${cs?.subjects?.name ?? 'Subject'}`;

  if (!isStaff) {
    const { data: progressRows } = await supabase.rpc('my_assignment_progress');
    const mine = (progressRows ?? []).find((p) => p.assignment_id === a.id);
    const progress: ProgressValue = (mine?.progress as ProgressValue | undefined) ?? 'not_started';
    return (
      <div className="grid gap-6">
        <Link
          href="/assignments"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
        >
          <ArrowLeft className="size-4" /> All assignments
        </Link>
        <PageHeader
          title={a.title}
          description={`${classSubjectLabel} · ${Number(a.max_points)} points`}
        />
        <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
          <Card>
            <CardHeader>
              <CardTitle>Instructions</CardTitle>
              <CardDescription>
                Due {a.due_at ? formatDateTime(a.due_at, timeZone) : 'with no due date'}
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-6">
              <p className="text-sm leading-6 whitespace-pre-line">
                {a.description || 'Your teacher has not added instructions.'}
              </p>
              <AttachmentPanel
                schoolId={sid}
                assignmentId={a.id}
                attachments={attachments}
                canManage={false}
              />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Your progress</CardTitle>
              <CardDescription>Only you and your teachers see this.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              <Badge
                variant={
                  progress === 'completed' || progress === 'submitted' ? 'success' : 'secondary'
                }
                className="w-fit"
              >
                {PROGRESS_LABEL[progress]}
              </Badge>
              <ProgressControl
                assignmentId={a.id}
                current={progress}
                allowSubmissions={a.allow_submissions}
              />
              <p className="text-muted-foreground text-xs">
                Grades appear on{' '}
                <Link href="/grades" className="underline">
                  My grades
                </Link>{' '}
                once your teacher publishes them.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  const isAdmin = ctx.roles.includes('school_admin');
  const canManage = can(ctx.roles, 'assignments.manage');
  const [{ data: classSubjects }, { data: categories }, { data: terms }] = await Promise.all([
    supabase
      .from('class_subjects')
      .select('id, classes(name), subjects(name), teacher_assignments(teacher_id)')
      .eq('school_id', sid),
    supabase.from('grading_categories').select('id, name, class_subject_id').eq('school_id', sid),
    supabase.from('academic_terms').select('id, name').eq('school_id', sid).order('starts_on'),
  ]);
  const ownClassSubjects = (classSubjects ?? []).filter(
    (c) => isAdmin || c.teacher_assignments.some((t) => t.teacher_id === ctx.user.id),
  );
  const classOptions: ClassSubjectOption[] = ownClassSubjects.map((c) => {
    const cl = c.classes as unknown as { name: string } | null;
    const su = c.subjects as unknown as { name: string } | null;
    return { id: c.id, label: `${cl?.name ?? 'Class'} · ${su?.name ?? 'Subject'}` };
  });
  // Keep the current class subject selectable even if this teacher is not the one teaching it.
  if (cs && !classOptions.some((c) => c.id === cs.id))
    classOptions.push({ id: cs.id, label: classSubjectLabel });
  const categoryOptions: CategoryOption[] = (categories ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    classSubjectId: c.class_subject_id,
  }));
  const termOptions: TermOption[] = (terms ?? []).map((t) => ({ id: t.id, name: t.name }));

  const due = a.due_at ? utcIsoToZoned(a.due_at, timeZone) : null;
  const statusValue =
    a.status === 'draft' || a.status === 'published' || a.status === 'archived'
      ? a.status
      : 'draft';

  return (
    <div className="grid gap-6">
      <Link
        href="/assignments"
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
      >
        <ArrowLeft className="size-4" /> All assignments
      </Link>
      <PageHeader
        title={a.title}
        description={classSubjectLabel}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant={a.status === 'published' ? 'success' : 'secondary'}
              className="capitalize"
            >
              {a.status}
            </Badge>
            {cs && (
              <Button asChild variant="outline" size="sm">
                <Link href={`/gradebook/${cs.id}`}>
                  <BookOpenCheck /> Open gradebook
                </Link>
              </Button>
            )}
          </div>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <Card>
          <CardHeader>
            <CardTitle>Edit assignment</CardTitle>
            <CardDescription>
              {canManage
                ? 'Changes take effect for students straight away when published.'
                : 'You can view this assignment.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {canManage ? (
              <AssignmentForm
                assignmentId={a.id}
                defaults={{
                  classSubjectId: a.class_subject_id,
                  kind: a.kind,
                  title: a.title,
                  description: a.description ?? '',
                  dueDate: due?.date ?? '',
                  dueTime: due && due.time !== '23:59' ? due.time : '',
                  maxPoints: String(Number(a.max_points)),
                  weight: String(Number(a.weight)),
                  categoryId: a.category_id ?? '',
                  termId: a.term_id ?? '',
                  allowExtraCredit: a.allow_extra_credit,
                  allowSubmissions: a.allow_submissions,
                  status: statusValue,
                }}
                classSubjects={classOptions}
                categories={categoryOptions}
                terms={termOptions}
              />
            ) : (
              <p className="text-muted-foreground text-sm">
                Only the assigned teacher or a school administrator can edit this assignment.
              </p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="grid gap-6 pt-6">
            <AttachmentPanel
              schoolId={sid}
              assignmentId={a.id}
              attachments={attachments}
              canManage={canManage}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
