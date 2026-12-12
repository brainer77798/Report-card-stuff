import 'server-only';
import { createClient } from '@/lib/supabase/server';
import type { AppContext } from '@/lib/auth/session';
import { addDays, todayInZone } from '@/lib/calculations/dates';
import { summarizeAttendance, type AttendanceSummary } from '@/lib/calculations/attendance';
import type { BarDatum } from '@/components/charts/charts';

/**
 * Every number on every dashboard comes from the database through the caller's own session, so RLS decides what
 * each role can see. Nothing here is hardcoded or estimated. Empty results render as empty states, never zeros
 * presented as data.
 */

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

function nameOf(value: unknown): string {
  if (
    value &&
    typeof value === 'object' &&
    'name' in value &&
    typeof (value as { name: unknown }).name === 'string'
  ) {
    return (value as { name: string }).name;
  }
  return '';
}

// ---------------------------------------------------------------------------------------------
// School administrator
// ---------------------------------------------------------------------------------------------

export interface AdminOverview {
  counts: {
    activeStudents: number;
    activeClasses: number;
    activeTeachers: number;
    pendingInvitations: number;
    awaitingPublication: number;
  };
  upcoming: { id: string; title: string; dueAt: string; className: string; subjectName: string }[];
  distribution: BarDatum[];
  subjectAverages: { id: string; label: string; average: number | null; graded: number }[];
}

export async function loadAdminOverview(ctx: AppContext): Promise<AdminOverview> {
  const supabase = await createClient();
  const sid = ctx.school!.schoolId;
  const now = new Date();
  const weekAhead = addDays(todayInZone(ctx.school!.timezone, now), 7);

  const [
    activeStudents,
    activeClasses,
    activeTeachers,
    pendingInvitations,
    awaitingPublication,
    upcoming,
    distribution,
    averages,
  ] = await Promise.all([
    supabase
      .from('students')
      .select('id', { count: 'exact', head: true })
      .eq('school_id', sid)
      .eq('status', 'active'),
    supabase
      .from('classes')
      .select('id', { count: 'exact', head: true })
      .eq('school_id', sid)
      .eq('status', 'active'),
    supabase
      .from('school_memberships')
      .select('id', { count: 'exact', head: true })
      .eq('school_id', sid)
      .eq('role', 'teacher')
      .eq('status', 'active'),
    supabase
      .from('school_invitations')
      .select('id', { count: 'exact', head: true })
      .eq('school_id', sid)
      .eq('status', 'pending'),
    supabase
      .from('assessment_results')
      .select('id', { count: 'exact', head: true })
      .eq('school_id', sid)
      .eq('status', 'graded')
      .eq('is_published', false),
    supabase
      .from('assignments')
      .select('id, title, due_at, class_subjects(classes(name), subjects(name))')
      .eq('school_id', sid)
      .eq('status', 'published')
      .gte('due_at', now.toISOString())
      .lt('due_at', `${weekAhead}T23:59:59Z`)
      .order('due_at', { ascending: true })
      .limit(8),
    supabase.rpc('analytics_grade_distribution', { p_school_id: sid }),
    supabase.rpc('analytics_subject_averages', { p_school_id: sid }),
  ]);

  return {
    counts: {
      activeStudents: activeStudents.count ?? 0,
      activeClasses: activeClasses.count ?? 0,
      activeTeachers: activeTeachers.count ?? 0,
      pendingInvitations: pendingInvitations.count ?? 0,
      awaitingPublication: awaitingPublication.count ?? 0,
    },
    upcoming: (upcoming.data ?? []).map((a) => {
      const cs = a.class_subjects as unknown as { classes: unknown; subjects: unknown } | null;
      return {
        id: a.id,
        title: a.title,
        dueAt: a.due_at ?? '',
        className: nameOf(cs?.classes),
        subjectName: nameOf(cs?.subjects),
      };
    }),
    distribution: (distribution.data ?? []).map((row) => ({
      label: row.bucket,
      value: Number(row.results),
    })),
    subjectAverages: (averages.data ?? []).slice(0, 10).map((row) => ({
      id: row.class_subject_id,
      label: `${row.subject_name} · ${row.class_name}`,
      average: row.avg_percent === null ? null : Number(row.avg_percent),
      graded: Number(row.graded_results),
    })),
  };
}

// ---------------------------------------------------------------------------------------------
// Teacher
// ---------------------------------------------------------------------------------------------

export interface TeacherOverview {
  classes: {
    classSubjectId: string;
    classId: string;
    className: string;
    subjectName: string;
    color: string;
    students: number;
    calcMethod: string;
  }[];
  upcoming: {
    id: string;
    title: string;
    dueAt: string | null;
    status: string;
    classSubjectId: string;
    subjectName: string;
    className: string;
  }[];
  recentlyDue: number;
  attendanceMissing: { classId: string; className: string }[];
  distribution: BarDatum[];
}

export async function loadTeacherOverview(ctx: AppContext): Promise<TeacherOverview> {
  const supabase = await createClient();
  const sid = ctx.school!.schoolId;
  const today = todayInZone(ctx.school!.timezone);
  const now = new Date();
  const fortnightAgo = new Date(now.getTime() - 14 * 86_400_000).toISOString();

  const mine = await supabase
    .from('teacher_assignments')
    .select(
      'class_subject_id, class_subjects(id, calc_method, class_id, classes(id, name), subjects(name, color))',
    )
    .eq('teacher_id', ctx.user.id);
  const rows = mine.data ?? [];
  const classSubjectIds = rows.map((r) => r.class_subject_id);

  const classIds = [
    ...new Set(rows.map((r) => r.class_subjects?.class_id).filter((x): x is string => !!x)),
  ];
  const [enrollments, upcoming, dueRecently, attendanceToday, distribution] = await Promise.all([
    classIds.length
      ? supabase
          .from('class_enrollments')
          .select('class_id')
          .in('class_id', classIds)
          .eq('status', 'active')
      : Promise.resolve({ data: [] as { class_id: string }[] }),
    classSubjectIds.length
      ? supabase
          .from('assignments')
          .select(
            'id, title, due_at, status, class_subject_id, class_subjects(classes(name), subjects(name))',
          )
          .in('class_subject_id', classSubjectIds)
          .neq('status', 'archived')
          .or(`due_at.gte.${now.toISOString()},due_at.is.null`)
          .order('due_at', { ascending: true, nullsFirst: false })
          .limit(8)
      : Promise.resolve({ data: [] }),
    classSubjectIds.length
      ? supabase
          .from('assignments')
          .select('id', { count: 'exact', head: true })
          .in('class_subject_id', classSubjectIds)
          .eq('status', 'published')
          .gte('due_at', fortnightAgo)
          .lt('due_at', now.toISOString())
      : Promise.resolve({ count: 0 }),
    classIds.length
      ? supabase
          .from('attendance_records')
          .select('class_id')
          .eq('school_id', sid)
          .eq('attendance_date', today)
          .in('class_id', classIds)
      : Promise.resolve({ data: [] as { class_id: string }[] }),
    supabase.rpc('analytics_grade_distribution', { p_school_id: sid }),
  ]);

  const counts = new Map<string, number>();
  for (const e of enrollments.data ?? []) counts.set(e.class_id, (counts.get(e.class_id) ?? 0) + 1);
  const recordedToday = new Set((attendanceToday.data ?? []).map((r) => r.class_id));

  const classes = rows
    .filter((r) => r.class_subjects)
    .map((r) => {
      const cs = r.class_subjects!;
      return {
        classSubjectId: cs.id,
        classId: cs.class_id,
        className: nameOf(cs.classes),
        subjectName: nameOf(cs.subjects),
        color: (cs.subjects as { color?: string } | null)?.color ?? '#6366f1',
        students: counts.get(cs.class_id) ?? 0,
        calcMethod: cs.calc_method,
      };
    })
    .sort(
      (a, b) =>
        a.className.localeCompare(b.className) || a.subjectName.localeCompare(b.subjectName),
    );

  const uniqueClasses = [...new Map(classes.map((c) => [c.classId, c])).values()];

  return {
    classes,
    upcoming: (upcoming.data ?? []).map((a) => {
      const cs = a.class_subjects as unknown as { classes: unknown; subjects: unknown } | null;
      return {
        id: a.id,
        title: a.title,
        dueAt: a.due_at,
        status: a.status,
        classSubjectId: a.class_subject_id,
        subjectName: nameOf(cs?.subjects),
        className: nameOf(cs?.classes),
      };
    }),
    recentlyDue: dueRecently.count ?? 0,
    attendanceMissing: uniqueClasses
      .filter((c) => !recordedToday.has(c.classId))
      .map((c) => ({ classId: c.classId, className: c.className })),
    distribution: (distribution.data ?? []).map((row) => ({
      label: row.bucket,
      value: Number(row.results),
    })),
  };
}

// ---------------------------------------------------------------------------------------------
// Student
// ---------------------------------------------------------------------------------------------

export interface StudentOverview {
  studentId: string | null;
  upcoming: {
    id: string;
    title: string;
    dueAt: string | null;
    subjectName: string;
    className: string;
    progress: string;
    allowSubmissions: boolean;
  }[];
  recentGrades: {
    id: string;
    title: string;
    score: number | null;
    maxPoints: number;
    percent: number | null;
    subjectName: string;
    status: string;
    isLate: boolean;
  }[];
  termGrades: {
    id: string;
    subjectName: string;
    className: string;
    percentage: number | null;
    letter: string | null;
    createdAt: string;
  }[];
  attendance: AttendanceSummary;
  events: { id: string; title: string; startsAt: string; category: string; allDay: boolean }[];
  gradeTrend: Record<string, string | number | null>[];
  trendSeries: { key: string; label: string }[];
}

export async function loadStudentOverview(ctx: AppContext): Promise<StudentOverview> {
  const supabase = await createClient();
  const sid = ctx.school!.schoolId;
  const now = new Date();

  const { data: student } = await supabase
    .from('students')
    .select('id')
    .eq('school_id', sid)
    .eq('user_id', ctx.user.id)
    .maybeSingle();
  const studentId = student?.id ?? null;

  const [upcoming, progress, results, terms, attendance, events] = await Promise.all([
    supabase
      .from('assignments')
      .select('id, title, due_at, allow_submissions, class_subjects(classes(name), subjects(name))')
      .eq('status', 'published')
      .or(`due_at.gte.${now.toISOString()},due_at.is.null`)
      .order('due_at', { ascending: true, nullsFirst: false })
      .limit(8),
    supabase.rpc('my_assignment_progress'),
    supabase
      .from('assessment_results')
      .select(
        'id, score, status, is_late, published_at, assignments(title, max_points, class_subjects(subjects(name)))',
      )
      .eq('is_published', true)
      .order('published_at', { ascending: false })
      .limit(40),
    supabase
      .from('term_grades')
      .select('id, percentage, letter, created_at, class_subjects(classes(name), subjects(name))')
      .order('created_at', { ascending: false })
      .limit(20),
    studentId
      ? supabase.from('attendance_records').select('status').eq('student_id', studentId)
      : Promise.resolve({ data: [] as { status: 'present' | 'absent' | 'late' | 'excused' }[] }),
    supabase
      .from('planner_events')
      .select('id, title, starts_at, category, all_day')
      .gte('starts_at', now.toISOString())
      .order('starts_at', { ascending: true })
      .limit(5),
  ]);

  const progressById = new Map((progress.data ?? []).map((p) => [p.assignment_id, p.progress]));

  const gradeRows = (results.data ?? []).map((r) => {
    const a = r.assignments as unknown as {
      title: string;
      max_points: number;
      class_subjects: { subjects: unknown } | null;
    } | null;
    const max = Number(a?.max_points ?? 100);
    const score = r.score === null ? null : Number(r.score);
    return {
      id: r.id,
      title: a?.title ?? 'Assignment',
      score,
      maxPoints: max,
      percent: score === null || max === 0 ? null : Math.round((score / max) * 1000) / 10,
      subjectName: nameOf(a?.class_subjects?.subjects),
      status: r.status,
      isLate: r.is_late,
      publishedAt: r.published_at ?? '',
    };
  });

  const trendSubjects = [...new Set(gradeRows.map((g) => g.subjectName).filter(Boolean))].slice(
    0,
    4,
  );
  const trend = gradeRows
    .filter((g) => g.percent !== null && trendSubjects.includes(g.subjectName))
    .slice()
    .reverse()
    .map((g, i) => ({ index: `#${i + 1}`, [g.subjectName]: g.percent }));

  return {
    studentId,
    upcoming: (upcoming.data ?? []).map((a) => {
      const cs = a.class_subjects as unknown as { classes: unknown; subjects: unknown } | null;
      return {
        id: a.id,
        title: a.title,
        dueAt: a.due_at,
        subjectName: nameOf(cs?.subjects),
        className: nameOf(cs?.classes),
        progress: progressById.get(a.id) ?? 'not_started',
        allowSubmissions: a.allow_submissions,
      };
    }),
    recentGrades: gradeRows.slice(0, 8).map(({ publishedAt: _p, ...g }) => g),
    termGrades: (terms.data ?? []).map((t) => {
      const cs = t.class_subjects as unknown as { classes: unknown; subjects: unknown } | null;
      return {
        id: t.id,
        subjectName: nameOf(cs?.subjects),
        className: nameOf(cs?.classes),
        percentage: t.percentage === null ? null : Number(t.percentage),
        letter: t.letter,
        createdAt: t.created_at,
      };
    }),
    attendance: summarizeAttendance((attendance.data ?? []).map((r) => r.status)),
    events: (events.data ?? []).map((e) => ({
      id: e.id,
      title: e.title,
      startsAt: e.starts_at,
      category: e.category,
      allDay: e.all_day,
    })),
    gradeTrend: trend as Record<string, string | number | null>[],
    trendSeries: trendSubjects.map((s) => ({ key: s, label: s })),
  };
}

// ---------------------------------------------------------------------------------------------
// Platform administrator (no academic data; aggregates only)
// ---------------------------------------------------------------------------------------------

export interface PlatformOverview {
  totals: Record<string, number>;
  schools: { id: string; name: string; status: string; kind: string; createdAt: string }[];
}

export async function loadPlatformOverview(): Promise<PlatformOverview> {
  const supabase = await createClient();
  const [overview, schools] = await Promise.all([
    supabase.rpc('platform_overview'),
    supabase
      .from('schools')
      .select('id, name, status, kind, created_at')
      .order('created_at', { ascending: false })
      .limit(12),
  ]);
  const raw = (overview.data ?? {}) as Json;
  const totals: Record<string, number> = {};
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw)) if (typeof v === 'number') totals[k] = v;
  }
  return {
    totals,
    schools: (schools.data ?? []).map((s) => ({
      id: s.id,
      name: s.name,
      status: s.status,
      kind: s.kind,
      createdAt: s.created_at,
    })),
  };
}
