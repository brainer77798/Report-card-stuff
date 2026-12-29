import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';
import type { AppContext } from '@/lib/auth/session';
import { can } from '@/lib/permissions';
import { addDays, todayInZone } from '@/lib/calculations/dates';
import { summarizeAttendance, type AttendanceStatus } from '@/lib/calculations/attendance';
import { computeTermGrades, type TermResult } from '@/lib/calculations/term';
import { loadGradebookBase } from '@/features/gradebook/data';
import type { ExportTable } from '@/lib/exports/render';

type Supa = SupabaseClient<Database>;
export type ReportKind =
  | 'report_card'
  | 'class_report'
  | 'subject_report'
  | 'grade_report'
  | 'attendance_report'
  | 'term_summary';

export interface ReportInput {
  kind: ReportKind;
  classSubjectId?: string;
  classId?: string;
  termId?: string;
  studentId?: string;
}

export type BuildResult =
  { ok: true; table: ExportTable } | { ok: false; status: number; error: string };

const ATTENDANCE_DAYS = 30;
const fail = (status: number, error: string): BuildResult => ({ ok: false, status, error });
const pct = (v: number | null | undefined) =>
  v === null || v === undefined ? null : Math.round(Number(v) * 100) / 100;

/**
 * Builds the rows for one report. Every query runs through the caller's session, so RLS decides what each row can
 * contain. Students may only ask for their own report card; that check is repeated here so the response is clear.
 */
export async function buildReport(
  supabase: Supa,
  ctx: AppContext,
  input: ReportInput,
  timeZone: string,
): Promise<BuildResult> {
  const schoolId = ctx.school!.schoolId;
  const isStaff = can(ctx.roles, 'reports.staff');
  const today = todayInZone(timeZone);
  const since = addDays(today, -ATTENDANCE_DAYS);

  if (input.kind === 'report_card') {
    if (!input.studentId) return fail(400, 'Choose a student for this report.');
    if (!isStaff) {
      const { data: own } = await supabase
        .from('students')
        .select('id')
        .eq('id', input.studentId)
        .eq('user_id', ctx.user.id)
        .maybeSingle();
      if (!own) return fail(403, 'You can only download your own report card.');
    }
    const [{ data: student }, { data: grades }, { data: terms }, { data: att }] = await Promise.all(
      [
        supabase
          .from('students')
          .select('full_name, student_number')
          .eq('id', input.studentId)
          .maybeSingle(),
        supabase
          .from('term_grades')
          .select('term_id, percentage, letter, class_subjects(subjects(name), classes(name))')
          .eq('student_id', input.studentId)
          .order('created_at'),
        supabase.from('academic_terms').select('id, name').eq('school_id', schoolId),
        supabase
          .from('attendance_records')
          .select('status')
          .eq('student_id', input.studentId)
          .gte('attendance_date', since),
      ],
    );
    if (!student) return fail(404, 'That student could not be found.');
    const termNames = new Map((terms ?? []).map((t) => [t.id, t.name]));
    const summary = summarizeAttendance((att ?? []).map((a) => a.status as AttendanceStatus));
    return {
      ok: true,
      table: {
        title: `Report card: ${student.full_name}`,
        subtitle: `Student number ${student.student_number ?? '—'} · attendance rate last ${ATTENDANCE_DAYS} days: ${summary.rate === null ? 'n/a' : `${Math.round(summary.rate * 1000) / 10}%`}`,
        headers: ['Subject', 'Class', 'Term', 'Percentage', 'Letter'],
        rows: (grades ?? []).map((g) => {
          const cs = g.class_subjects as unknown as {
            subjects: { name: string } | null;
            classes: { name: string } | null;
          } | null;
          const termName = g.term_id ? (termNames.get(g.term_id) ?? '—') : '—';
          return [
            cs?.subjects?.name ?? '—',
            cs?.classes?.name ?? '—',
            termName,
            pct(g.percentage),
            g.letter,
          ];
        }),
      },
    };
  }

  if (input.kind === 'grade_report') {
    if (!isStaff) return fail(403, 'Grade reports are for staff.');
    if (!input.classSubjectId || !input.termId)
      return fail(400, 'Choose a class subject and a term.');
    const base = await loadGradebookBase(supabase, input.classSubjectId);
    if (!base) return fail(404, 'That class subject could not be found.');
    const termAssignments = base.assignments.filter(
      (a) => a.termId === input.termId && a.status === 'published',
    );
    const ids = new Set(termAssignments.map((a) => a.id));
    const results: TermResult[] = base.results
      .filter((r) => ids.has(r.assignmentId))
      .map((r) => ({
        assignmentId: r.assignmentId,
        studentId: r.studentId,
        score: r.score,
        status: r.status,
      }));
    const grades = computeTermGrades({
      calcMethod: base.classSubject.calcMethod,
      roundingMode: base.classSubject.roundingMode,
      roundingPrecision: base.classSubject.roundingPrecision,
      categories: base.categories.map((c) => ({
        id: c.id,
        name: c.name,
        weight: c.weight,
        dropLowest: c.dropLowest,
      })),
      assignments: termAssignments.map((a) => ({
        id: a.id,
        categoryId: a.categoryId,
        maxPoints: a.maxPoints,
        weight: a.weight,
      })),
      results,
      students: base.students.map((s) => s.id),
      scale: base.scale,
    });
    const byId = new Map(grades.map((g) => [g.studentId, g]));
    return {
      ok: true,
      table: {
        title: `Grade report: ${base.classSubject.subjectName} · ${base.classSubject.className}`,
        subtitle:
          'Calculated from published work in the selected term. Not published as term grades.',
        headers: ['Student', 'Student number', 'Percentage', 'Letter', 'Graded items'],
        rows: base.students.map((s) => {
          const g = byId.get(s.id);
          return [
            s.fullName,
            s.studentNumber,
            pct(g?.percentage),
            g?.letter ?? null,
            g?.countedItems ?? 0,
          ];
        }),
      },
    };
  }

  if (input.kind === 'attendance_report' || input.kind === 'class_report') {
    if (!isStaff) return fail(403, 'Class reports are for staff.');
    if (!input.classId) return fail(400, 'Choose a class.');
    const [{ data: className }, { data: roster }, { data: att }] = await Promise.all([
      supabase.from('classes').select('name').eq('id', input.classId).maybeSingle(),
      supabase
        .from('class_enrollments')
        .select('student_id, students(full_name, student_number)')
        .eq('class_id', input.classId)
        .eq('status', 'active'),
      supabase
        .from('attendance_records')
        .select('student_id, status')
        .eq('class_id', input.classId)
        .gte('attendance_date', since),
    ]);
    if (!className) return fail(404, 'That class could not be found.');
    const perStudent = new Map<string, AttendanceStatus[]>();
    for (const a of att ?? []) {
      const list = perStudent.get(a.student_id) ?? [];
      list.push(a.status as AttendanceStatus);
      perStudent.set(a.student_id, list);
    }
    const headers = [
      'Student',
      'Student number',
      'Present',
      'Late',
      'Absent',
      'Excused',
      'Attendance rate',
    ];
    const out = (roster ?? [])
      .map((r) => ({
        id: r.student_id,
        s: r.students as unknown as { full_name: string; student_number: string | null } | null,
      }))
      .filter(
        (r): r is { id: string; s: { full_name: string; student_number: string | null } } => !!r.s,
      )
      .sort((a, b) => a.s.full_name.localeCompare(b.s.full_name))
      .map(({ id, s }) => {
        const sum = summarizeAttendance(perStudent.get(id) ?? []);
        return [
          s.full_name,
          s.student_number,
          sum.present,
          sum.late,
          sum.absent,
          sum.excused,
          sum.rate === null ? null : Math.round(sum.rate * 1000) / 10,
        ] as (string | number | null)[];
      });
    return {
      ok: true,
      table: {
        title: `${input.kind === 'class_report' ? 'Class report' : 'Attendance report'}: ${className.name}`,
        subtitle: `Attendance from ${since} to ${today}. Rate counts late as present; excused days are not counted.`,
        headers,
        rows: out,
      },
    };
  }

  if (input.kind === 'subject_report') {
    if (!isStaff) return fail(403, 'Subject reports are for staff.');
    if (!input.classSubjectId) return fail(400, 'Choose a class subject.');
    const { data, error } = await supabase.rpc('analytics_assignment_stats', {
      p_class_subject_id: input.classSubjectId,
    });
    if (error) return fail(403, 'You do not have access to this subject.');
    return {
      ok: true,
      table: {
        title: 'Subject report: assignment results',
        headers: ['Assignment', 'Due', 'Average %', 'Graded', 'Missing', 'Enrolled'],
        rows: (data ?? []).map((a) => [
          a.title,
          a.due_at ? a.due_at.slice(0, 10) : null,
          pct(a.avg_percent),
          Number(a.graded),
          Number(a.missing),
          Number(a.enrolled),
        ]),
      },
    };
  }

  if (input.kind === 'term_summary') {
    if (!isStaff) return fail(403, 'Term summaries are for staff.');
    if (!input.termId) return fail(400, 'Choose a term.');
    const [{ data: term }, { data, error }] = await Promise.all([
      supabase.from('academic_terms').select('name').eq('id', input.termId).maybeSingle(),
      supabase.rpc('analytics_subject_averages', {
        p_school_id: schoolId,
        p_term_id: input.termId,
      }),
    ]);
    if (error) return fail(403, 'You do not have access to this term summary.');
    return {
      ok: true,
      table: {
        title: `Term summary: ${term?.name ?? 'Term'}`,
        subtitle: 'Average of published results per subject and class.',
        headers: ['Class', 'Subject', 'Average %', 'Graded results'],
        rows: (data ?? []).map((r) => [
          r.class_name,
          r.subject_name,
          pct(r.avg_percent),
          Number(r.graded_results),
        ]),
      },
    };
  }

  return fail(400, 'That report type is not available.');
}
