import Link from 'next/link';
import { ClipboardList } from 'lucide-react';
import { requireContext } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { isOverdue } from '@/lib/calculations/dates';
import { formatDateTime } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState, PageHeader } from '@/components/ui/feedback';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  AssignmentDialog,
  type CategoryOption,
  type ClassSubjectOption,
  type TermOption,
} from '@/features/assignments/components/assignment-forms';
import { PROGRESS_LABEL, type ProgressValue } from '@/features/assignments/constants';
import { cn } from '@/lib/utils';

export const metadata = { title: 'Assignments' };

const STATUS_FILTERS = ['all', 'draft', 'published', 'archived'] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number];

export default async function AssignmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const sp = await searchParams;
  const ctx = await requireContext({ allow: ['school_admin', 'teacher', 'student'] });
  const supabase = await createClient();
  const sid = ctx.school!.schoolId;
  const isStaff = ctx.roles.includes('teacher') || ctx.roles.includes('school_admin');
  const filter: StatusFilter = (STATUS_FILTERS as readonly string[]).includes(sp.status ?? '')
    ? (sp.status as StatusFilter)
    : 'all';

  const { data: school } = await supabase
    .from('schools')
    .select('timezone')
    .eq('id', sid)
    .maybeSingle();
  const timeZone = school?.timezone ?? 'UTC';

  if (!isStaff) {
    // Students see only published work in their classes (RLS enforces this); progress comes from their own rows.
    const [{ data: items }, { data: progress }] = await Promise.all([
      supabase
        .from('assignments')
        .select(
          'id, title, kind, due_at, max_points, allow_submissions, class_subjects(subjects(name), classes(name))',
        )
        .eq('status', 'published')
        .order('due_at', { ascending: true, nullsFirst: false }),
      supabase.rpc('my_assignment_progress'),
    ]);
    const progressById = new Map(
      (progress ?? []).map((p) => [p.assignment_id, p.progress as ProgressValue]),
    );
    return (
      <div className="grid gap-6">
        <PageHeader
          title="Assignments"
          description="Published work from your classes. Open an item to read it, download files and track your progress."
        />
        {(items ?? []).length === 0 ? (
          <EmptyState
            icon={<ClipboardList className="size-5" />}
            title="No assignments yet"
            description="Your teachers publish work here once it is ready."
          />
        ) : (
          <div className="overflow-x-auto rounded-xl border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Title</TableHead>
                  <TableHead>Subject</TableHead>
                  <TableHead>Due</TableHead>
                  <TableHead>Progress</TableHead>
                  <TableHead className="text-right">Open</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(items ?? []).map((a) => {
                  const cs = a.class_subjects as unknown as {
                    subjects: { name: string } | null;
                    classes: { name: string } | null;
                  } | null;
                  const p = progressById.get(a.id) ?? 'not_started';
                  const late = isOverdue(a.due_at) && p !== 'completed' && p !== 'submitted';
                  return (
                    <TableRow key={a.id}>
                      <TableCell className="font-medium">{a.title}</TableCell>
                      <TableCell>{cs?.subjects?.name ?? '—'}</TableCell>
                      <TableCell className={cn(late && 'text-destructive')}>
                        {a.due_at ? formatDateTime(a.due_at, timeZone) : 'No due date'}
                        {late && <span className="ml-2 text-xs font-medium">Overdue</span>}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={p === 'completed' || p === 'submitted' ? 'success' : 'secondary'}
                        >
                          {PROGRESS_LABEL[p]}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button asChild size="sm" variant="outline">
                          <Link href={`/assignments/${a.id}`}>Open</Link>
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    );
  }

  const isAdmin = ctx.roles.includes('school_admin');
  const [{ data: classSubjects }, { data: terms }, { data: assignments }] = await Promise.all([
    supabase
      .from('class_subjects')
      .select('id, classes(name), subjects(name), teacher_assignments(teacher_id)')
      .eq('school_id', sid),
    supabase.from('academic_terms').select('id, name').eq('school_id', sid).order('starts_on'),
    supabase
      .from('assignments')
      .select(
        'id, title, kind, status, due_at, max_points, class_subjects(id, classes(name), subjects(name))',
      )
      .eq('school_id', sid)
      .order('due_at', { ascending: true, nullsFirst: false })
      .limit(500),
  ]);

  const ownClassSubjects = (classSubjects ?? []).filter(
    (cs) => isAdmin || cs.teacher_assignments.some((t) => t.teacher_id === ctx.user.id),
  );
  const ownIds = new Set(ownClassSubjects.map((c) => c.id));
  const classOptions: ClassSubjectOption[] = ownClassSubjects.map((cs) => {
    const c = cs.classes as unknown as { name: string } | null;
    const s = cs.subjects as unknown as { name: string } | null;
    return { id: cs.id, label: `${c?.name ?? 'Class'} · ${s?.name ?? 'Subject'}` };
  });
  const { data: categories } = ownIds.size
    ? await supabase
        .from('grading_categories')
        .select('id, name, class_subject_id')
        .in('class_subject_id', [...ownIds])
    : { data: [] as { id: string; name: string; class_subject_id: string }[] };
  const categoryOptions: CategoryOption[] = (categories ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    classSubjectId: c.class_subject_id,
  }));
  const termOptions: TermOption[] = (terms ?? []).map((t) => ({ id: t.id, name: t.name }));

  const visible = (assignments ?? []).filter((a) => filter === 'all' || a.status === filter);

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Assignments"
        description="Create and publish work for your classes. Drafts stay hidden until you publish them."
        actions={
          <AssignmentDialog
            classSubjects={classOptions}
            categories={categoryOptions}
            terms={termOptions}
          />
        }
      />

      <nav aria-label="Filter by status" className="flex flex-wrap gap-1">
        {STATUS_FILTERS.map((f) => (
          <Link
            key={f}
            href={f === 'all' ? '/assignments' : `/assignments?status=${f}`}
            aria-current={filter === f ? 'page' : undefined}
            className={cn(
              'rounded-full border px-3 py-1 text-sm capitalize transition-colors',
              filter === f
                ? 'border-primary bg-primary/10 text-foreground font-medium'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {f}
          </Link>
        ))}
      </nav>

      {visible.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="size-5" />}
          title={filter === 'all' ? 'No assignments yet' : `No ${filter} assignments`}
          description={
            classOptions.length
              ? 'Create an assignment for one of your classes to get started.'
              : 'You have no class subjects yet, so there is nothing to attach work to.'
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Title</TableHead>
                <TableHead>Class and subject</TableHead>
                <TableHead>Due</TableHead>
                <TableHead>Max</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Open</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((a) => {
                const cs = a.class_subjects as unknown as {
                  id: string;
                  classes: { name: string } | null;
                  subjects: { name: string } | null;
                } | null;
                return (
                  <TableRow key={a.id}>
                    <TableCell className="font-medium">{a.title}</TableCell>
                    <TableCell>
                      {cs ? `${cs.classes?.name ?? ''} · ${cs.subjects?.name ?? ''}` : '—'}
                    </TableCell>
                    <TableCell>{a.due_at ? formatDateTime(a.due_at, timeZone) : '—'}</TableCell>
                    <TableCell className="tabular-nums">{Number(a.max_points)}</TableCell>
                    <TableCell>
                      <Badge
                        variant={a.status === 'published' ? 'success' : 'secondary'}
                        className="capitalize"
                      >
                        {a.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/assignments/${a.id}`}>Open</Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
