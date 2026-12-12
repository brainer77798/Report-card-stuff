import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';
import type {
  CalcMethod,
  ResultStatus,
  RoundingMode,
  ScaleLevel,
} from '@/lib/calculations/grading';

type Supa = SupabaseClient<Database>;

// The generated column types are plain strings; these guards narrow them to the grading unions at runtime.
const ROUNDING_MODES: RoundingMode[] = ['half_up', 'half_even', 'floor', 'ceil'];

export interface GradebookBase {
  classSubject: {
    id: string;
    schoolId: string;
    classId: string;
    className: string;
    subjectName: string;
    subjectColor: string;
    calcMethod: CalcMethod;
    roundingMode: RoundingMode;
    roundingPrecision: number;
    scaleId: string | null;
    configVersion: number;
  };
  categories: {
    id: string;
    name: string;
    weight: number;
    dropLowest: number;
    color: string;
    sortOrder: number;
  }[];
  assignments: {
    id: string;
    title: string;
    kind: 'assignment' | 'assessment';
    status: 'draft' | 'published' | 'archived';
    dueAt: string | null;
    maxPoints: number;
    weight: number;
    categoryId: string | null;
    termId: string | null;
    allowExtraCredit: boolean;
    allowSubmissions: boolean;
    publishedAt: string | null;
    /** True when at least one result for this assignment is currently visible to students. */
    hasPublishedResults: boolean;
  }[];
  students: { id: string; fullName: string; studentNumber: string | null }[];
  results: {
    id: string;
    assignmentId: string;
    studentId: string;
    score: number | null;
    status: ResultStatus;
    isLate: boolean;
    isPublished: boolean;
    commentCount: number;
  }[];
  scale: ScaleLevel[];
  terms: {
    id: string;
    name: string;
    startsOn: string;
    endsOn: string;
    academicYearId: string;
    isCurrent: boolean;
    sortOrder: number;
  }[];
}

function nameOf(value: unknown): string {
  return value && typeof value === 'object' && 'name' in value
    ? String((value as { name: unknown }).name)
    : '';
}

/**
 * Loads everything the gradebook needs for one class subject, through the caller's session so RLS applies.
 * Returns null when the class subject does not exist or is not visible to the caller.
 */
export async function loadGradebookBase(
  supabase: Supa,
  classSubjectId: string,
): Promise<GradebookBase | null> {
  const { data: cs } = await supabase
    .from('class_subjects')
    .select(
      'id, school_id, class_id, calc_method, rounding_mode, rounding_precision, grading_scale_id, grading_config_version, classes(name), subjects(name, color)',
    )
    .eq('id', classSubjectId)
    .maybeSingle();
  if (!cs) return null;

  const [categories, assignments, enrolled, school] = await Promise.all([
    supabase
      .from('grading_categories')
      .select('id, name, weight, drop_lowest, color, sort_order')
      .eq('class_subject_id', cs.id)
      .order('sort_order'),
    supabase
      .from('assignments')
      .select(
        'id, title, kind, status, due_at, max_points, weight, category_id, term_id, allow_extra_credit, allow_submissions, published_at',
      )
      .eq('class_subject_id', cs.id)
      .neq('status', 'archived')
      .order('due_at', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: true }),
    supabase
      .from('class_enrollments')
      .select('student_id, students(id, full_name, student_number)')
      .eq('class_id', cs.class_id)
      .eq('status', 'active'),
    supabase
      .from('schools')
      .select('default_grading_scale_id')
      .eq('id', cs.school_id)
      .maybeSingle(),
  ]);

  const assignmentIds = (assignments.data ?? []).map((a) => a.id);
  const [results, levels, terms] = await Promise.all([
    assignmentIds.length
      ? supabase
          .from('assessment_results')
          .select('id, assignment_id, student_id, score, status, is_late, is_published')
          .in('assignment_id', assignmentIds)
      : Promise.resolve({ data: [] }),
    supabase
      .from('grading_scale_levels')
      .select('label, min_percent, gpa_points, is_passing, scale_id')
      .order('min_percent', { ascending: false }),
    supabase
      .from('academic_terms')
      .select('id, name, starts_on, ends_on, academic_year_id, is_current, sort_order')
      .eq('school_id', cs.school_id)
      .order('starts_on'),
  ]);

  const scaleId = cs.grading_scale_id ?? school.data?.default_grading_scale_id ?? null;
  const resultRows = results.data ?? [];
  const resultIds = resultRows.map((r) => r.id);
  const comments = resultIds.length
    ? await supabase.from('grade_comments').select('result_id').in('result_id', resultIds)
    : { data: [] as { result_id: string }[] };
  const commentCounts = new Map<string, number>();
  for (const c of comments.data ?? [])
    commentCounts.set(c.result_id, (commentCounts.get(c.result_id) ?? 0) + 1);
  const publishedAssignments = new Set(
    resultRows.filter((r) => r.is_published).map((r) => r.assignment_id),
  );

  const students = (enrolled.data ?? [])
    .map(
      (e) =>
        e.students as unknown as {
          id: string;
          full_name: string;
          student_number: string | null;
        } | null,
    )
    .filter((s): s is { id: string; full_name: string; student_number: string | null } => !!s)
    .sort((a, b) => a.full_name.localeCompare(b.full_name))
    .map((s) => ({ id: s.id, fullName: s.full_name, studentNumber: s.student_number }));

  const scale = (levels.data ?? [])
    .filter((l) => (scaleId ? l.scale_id === scaleId : false))
    .map((l) => ({
      label: l.label,
      minPercent: Number(l.min_percent),
      gpaPoints: l.gpa_points === null ? null : Number(l.gpa_points),
      isPassing: l.is_passing,
    }));

  return {
    classSubject: {
      id: cs.id,
      schoolId: cs.school_id,
      classId: cs.class_id,
      className: nameOf(cs.classes),
      subjectName: nameOf(cs.subjects),
      subjectColor: (cs.subjects as unknown as { color?: string } | null)?.color ?? '#6366f1',
      calcMethod: cs.calc_method === 'average_percent' ? 'average_percent' : 'total_points',
      roundingMode: ROUNDING_MODES.find((m) => m === cs.rounding_mode) ?? 'half_up',
      roundingPrecision: cs.rounding_precision,
      scaleId,
      configVersion: cs.grading_config_version,
    },
    categories: (categories.data ?? []).map((c) => ({
      id: c.id,
      name: c.name,
      weight: Number(c.weight),
      dropLowest: c.drop_lowest,
      color: c.color,
      sortOrder: c.sort_order,
    })),
    assignments: (assignments.data ?? []).map((a) => ({
      id: a.id,
      title: a.title,
      kind: a.kind,
      status: a.status,
      dueAt: a.due_at,
      maxPoints: Number(a.max_points),
      weight: Number(a.weight),
      categoryId: a.category_id,
      termId: a.term_id,
      allowExtraCredit: a.allow_extra_credit,
      allowSubmissions: a.allow_submissions,
      publishedAt: a.published_at,
      hasPublishedResults: publishedAssignments.has(a.id),
    })),
    students,
    results: resultRows.map((r) => ({
      id: r.id,
      assignmentId: r.assignment_id,
      studentId: r.student_id,
      score: r.score === null ? null : Number(r.score),
      status: r.status,
      isLate: r.is_late,
      isPublished: r.is_published,
      commentCount: commentCounts.get(r.id) ?? 0,
    })),
    scale,
    terms: (terms.data ?? []).map((t) => ({
      id: t.id,
      name: t.name,
      startsOn: t.starts_on,
      endsOn: t.ends_on,
      academicYearId: t.academic_year_id,
      isCurrent: t.is_current,
      sortOrder: t.sort_order,
    })),
  };
}
