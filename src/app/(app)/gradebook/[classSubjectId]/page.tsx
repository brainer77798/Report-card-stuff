import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { requireContext } from '@/lib/auth/session';
import { can } from '@/lib/permissions';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validations/common';
import { loadGradebookBase } from '@/features/gradebook/data';
import {
  GradeGrid,
  cellKey,
  type GridAssignment,
  type GridCell,
  type GridStudent,
} from '@/features/gradebook/components/grade-grid';
import {
  CategoriesEditor,
  GradingSettingsForm,
  TermPublisher,
  type TermPreviewRow,
} from '@/features/gradebook/components/gradebook-panels';
import { computeTermGrades, type TermResult } from '@/lib/calculations/term';
import { diffTermGrades } from '@/lib/calculations/grading';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/input';
import { Notice, PageHeader } from '@/components/ui/feedback';
import { cn, formatDate } from '@/lib/utils';

export const metadata = { title: 'Gradebook' };

const TABS = [
  { key: 'grid', label: 'Grades' },
  { key: 'terms', label: 'Term grades' },
  { key: 'categories', label: 'Categories' },
  { key: 'settings', label: 'Calculation' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

export default async function GradebookDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ classSubjectId: string }>;
  searchParams: Promise<{ tab?: string; term?: string }>;
}) {
  const { classSubjectId } = await params;
  const sp = await searchParams;
  const parsed = uuidSchema.safeParse(classSubjectId);
  if (!parsed.success) notFound();
  const ctx = await requireContext({ allow: ['school_admin', 'teacher'] });
  const supabase = await createClient();
  const base = await loadGradebookBase(supabase, parsed.data);
  if (!base) notFound();

  const schoolId = base.classSubject.schoolId;
  const canEdit = can(ctx.roles, 'gradebook.edit');
  const canPublish = can(ctx.roles, 'gradebook.publish');
  const tab: TabKey = TABS.some((t) => t.key === sp.tab) ? (sp.tab as TabKey) : 'grid';

  // The selected term decides which assignments appear and which live term grade is computed. Work with no term is
  // shown in every view so nothing is hidden.
  const selectedTerm =
    base.terms.find((t) => t.id === sp.term) ??
    base.terms.find((t) => t.isCurrent) ??
    base.terms[0] ??
    null;
  const termId = selectedTerm?.id ?? null;
  const inTerm = (termIdOfAssignment: string | null) =>
    termId === null || termIdOfAssignment === termId || termIdOfAssignment === null;
  const termAssignments = base.assignments.filter((a) => inTerm(a.termId));
  const publishedInTerm = termAssignments.filter((a) => a.status === 'published');

  const [{ data: school }, { data: scales }] = await Promise.all([
    supabase.from('schools').select('timezone').eq('id', schoolId).maybeSingle(),
    supabase.from('grading_scales').select('id, name').eq('school_id', schoolId).order('name'),
  ]);
  const timeZone = school?.timezone ?? 'UTC';

  // Live term grades: published work in the selected term only, computed with the same engine the publish action uses.
  const allResults: TermResult[] = base.results.map((r) => ({
    assignmentId: r.assignmentId,
    studentId: r.studentId,
    score: r.score,
    status: r.status,
  }));
  const live = computeTermGrades({
    calcMethod: base.classSubject.calcMethod,
    roundingMode: base.classSubject.roundingMode,
    roundingPrecision: base.classSubject.roundingPrecision,
    categories: base.categories.map((c) => ({
      id: c.id,
      name: c.name,
      weight: c.weight,
      dropLowest: c.dropLowest,
    })),
    assignments: publishedInTerm.map((a) => ({
      id: a.id,
      categoryId: a.categoryId,
      maxPoints: a.maxPoints,
      weight: a.weight,
    })),
    results: allResults,
    students: base.students.map((s) => s.id),
    scale: base.scale,
  });
  const liveByStudent = new Map(live.map((g) => [g.studentId, g]));
  const nameByStudent = new Map(base.students.map((s) => [s.id, s.fullName]));

  const categoryById = new Map(base.categories.map((c) => [c.id, c]));
  const gridAssignments: GridAssignment[] = termAssignments.map((a) => {
    const cat = a.categoryId ? categoryById.get(a.categoryId) : undefined;
    return {
      id: a.id,
      title: a.title,
      maxPoints: a.maxPoints,
      categoryName: cat?.name ?? 'Uncategorised',
      categoryColor: cat?.color ?? '#94a3b8',
      status: a.status,
      hasPublishedResults: a.hasPublishedResults,
      allowExtraCredit: a.allowExtraCredit,
      dueLabel: a.dueAt ? formatDate(a.dueAt, { dateStyle: 'medium' }, timeZone) : null,
    };
  });

  const gridStudents: GridStudent[] = base.students.map((s) => {
    const g = liveByStudent.get(s.id);
    return {
      id: s.id,
      name: s.fullName,
      number: s.studentNumber,
      overall: g?.percentage ?? null,
      letter: g?.letter ?? null,
    };
  });

  const cells: Record<string, GridCell> = {};
  for (const r of base.results) {
    cells[cellKey(r.assignmentId, r.studentId)] = {
      resultId: r.id,
      score: r.score,
      status: r.status,
      isLate: r.isLate,
      isPublished: r.isPublished,
      commentCount: r.commentCount,
    };
  }

  // Term publishing: compare the live calculation with the latest non-revoked publication for this term.
  let lastPublished: { version: number; publishedAt: string; students: number } | null = null;
  let publishedSnapshot: { studentId: string; percentage: number | null; letter: string | null }[] =
    [];
  if (termId) {
    const { data: pub } = await supabase
      .from('grade_publications')
      .select('id, version, published_at')
      .eq('class_subject_id', base.classSubject.id)
      .eq('kind', 'term')
      .eq('term_id', termId)
      .is('revoked_at', null)
      .order('version', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (pub) {
      const { data: snapshot } = await supabase
        .from('term_grades')
        .select('student_id, percentage, letter')
        .eq('publication_id', pub.id);
      publishedSnapshot = (snapshot ?? []).map((s) => ({
        studentId: s.student_id,
        percentage: s.percentage === null ? null : Number(s.percentage),
        letter: s.letter,
      }));
      lastPublished = {
        version: pub.version,
        publishedAt: pub.published_at,
        students: publishedSnapshot.length,
      };
    }
  }
  const changes = diffTermGrades(publishedSnapshot, live).map((c) => ({
    ...c,
    name: nameByStudent.get(c.studentId) ?? 'Student',
  }));
  const termRows: TermPreviewRow[] = base.students.map((s) => {
    const g = liveByStudent.get(s.id);
    return {
      studentId: s.id,
      name: s.fullName,
      percentage: g?.percentage ?? null,
      letter: g?.letter ?? null,
    };
  });

  const tabHref = (key: TabKey) =>
    `/gradebook/${base.classSubject.id}?tab=${key}${termId ? `&term=${termId}` : ''}`;

  return (
    <div className="grid gap-6">
      <div>
        <Link
          href="/gradebook"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
        >
          <ArrowLeft className="size-4" /> All gradebooks
        </Link>
      </div>

      <PageHeader
        title={`${base.classSubject.subjectName} · ${base.classSubject.className}`}
        description={`${base.classSubject.calcMethod === 'average_percent' ? 'Average percent' : 'Total points'} · rounded to ${base.classSubject.roundingPrecision} decimal places`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">Configuration v{base.classSubject.configVersion}</Badge>
            <Button asChild variant="outline" size="sm">
              <Link href="/assignments">Manage assignments</Link>
            </Button>
          </div>
        }
      />

      {base.terms.length > 0 && (
        <form method="get" className="flex flex-wrap items-end gap-2" aria-label="Choose term">
          <input type="hidden" name="tab" value={tab} />
          <div className="grid gap-1">
            <label htmlFor="term" className="text-muted-foreground text-xs font-medium">
              Term
            </label>
            <Select id="term" name="term" defaultValue={termId ?? ''} className="h-9 w-56">
              {base.terms.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </div>
          <Button type="submit" variant="outline" size="sm">
            Show term
          </Button>
        </form>
      )}

      {tab === 'grid' && publishedInTerm.length === 0 && (
        <Notice tone="info">
          Live overall grades count only published assignments. Publish work from the buttons under
          each column header.
        </Notice>
      )}

      <nav aria-label="Gradebook sections" className="flex gap-1 overflow-x-auto border-b">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={tabHref(t.key)}
            aria-current={tab === t.key ? 'page' : undefined}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors',
              tab === t.key
                ? 'border-primary text-foreground'
                : 'text-muted-foreground hover:text-foreground border-transparent',
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {tab === 'grid' && (
        <GradeGrid
          canEdit={canEdit}
          canPublish={canPublish}
          students={gridStudents}
          assignments={gridAssignments}
          cells={cells}
          timeZone={timeZone}
        />
      )}

      {tab === 'terms' && (
        <section aria-labelledby="terms-heading" className="grid gap-4">
          <h2 id="terms-heading" className="sr-only">
            Term grades
          </h2>
          {!termId ? (
            <Notice tone="warning">
              Create an academic term in Schools before publishing term grades.
            </Notice>
          ) : (
            <TermPublisher
              classSubjectId={base.classSubject.id}
              termId={termId}
              termName={selectedTerm?.name ?? 'Term'}
              rows={termRows}
              changes={changes}
              lastPublished={lastPublished}
              canPublish={canPublish}
              publishableCount={base.students.length}
            />
          )}
        </section>
      )}

      {tab === 'categories' && (
        <section aria-labelledby="cat-heading" className="grid gap-4">
          <h2 id="cat-heading" className="text-base font-semibold">
            Grading categories
          </h2>
          <CategoriesEditor
            classSubjectId={base.classSubject.id}
            categories={base.categories.map((c) => ({
              id: c.id,
              name: c.name,
              weight: c.weight,
              dropLowest: c.dropLowest,
            }))}
            canEdit={canEdit}
          />
        </section>
      )}

      {tab === 'settings' && (
        <section aria-labelledby="settings-heading" className="grid gap-4">
          <h2 id="settings-heading" className="text-base font-semibold">
            Calculation settings
          </h2>
          <GradingSettingsForm
            classSubjectId={base.classSubject.id}
            defaults={{
              calcMethod: base.classSubject.calcMethod,
              roundingMode: base.classSubject.roundingMode,
              roundingPrecision: String(base.classSubject.roundingPrecision),
              scaleId: base.classSubject.scaleId ?? '',
            }}
            scales={(scales ?? []).map((s) => ({ id: s.id, label: s.name }))}
          />
        </section>
      )}
    </div>
  );
}
