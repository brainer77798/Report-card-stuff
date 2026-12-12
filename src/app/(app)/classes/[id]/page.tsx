import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, BookOpenCheck, ClipboardCheck } from 'lucide-react';
import { requireContext } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validations/common';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState, PageHeader, StatCard } from '@/components/ui/feedback';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDate } from '@/lib/utils';
import {
  AssignSubjectForm,
  ClassForm,
  ClassStatusButton,
  EnrollForm,
  EnrollmentRowActions,
  RemoveClassSubjectButton,
  StatusBadge,
  TeacherSelect,
} from '@/features/curriculum/components/curriculum-forms';

export const metadata = { title: 'Class' };

export default async function ClassDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) notFound();
  const ctx = await requireContext({ allow: ['school_admin', 'teacher'] });
  const supabase = await createClient();
  const sid = ctx.school!.schoolId;
  const isAdmin = ctx.roles.includes('school_admin');

  const { data: cls } = await supabase
    .from('classes')
    .select('*')
    .eq('id', parsed.data)
    .eq('school_id', sid)
    .maybeSingle();
  if (!cls) notFound();

  const [years, roster, students, classSubjects, subjects, teachers] = await Promise.all([
    supabase
      .from('academic_years')
      .select('id, name, status')
      .eq('school_id', sid)
      .neq('status', 'archived')
      .order('starts_on', { ascending: false }),
    supabase
      .from('class_enrollments')
      .select('id, status, enrolled_on, students(id, full_name, student_number)')
      .eq('class_id', cls.id)
      .order('created_at'),
    supabase
      .from('students')
      .select('id, full_name, student_number')
      .eq('school_id', sid)
      .eq('status', 'active')
      .order('full_name')
      .limit(1000),
    supabase
      .from('class_subjects')
      .select(
        'id, calc_method, subject_id, subjects(name, color), teacher_assignments(teacher_id, profiles(full_name))',
      )
      .eq('class_id', cls.id),
    supabase
      .from('subjects')
      .select('id, name')
      .eq('school_id', sid)
      .eq('status', 'active')
      .order('name'),
    isAdmin
      ? supabase
          .from('school_memberships')
          .select('user_id, profiles(full_name)')
          .eq('school_id', sid)
          .eq('status', 'active')
          .in('role', ['teacher', 'school_admin'])
      : Promise.resolve({ data: [] }),
  ]);

  const teacherOptions = [
    ...new Map(
      (teachers.data ?? []).map((t) => [
        t.user_id,
        {
          id: t.user_id,
          label:
            (t.profiles as unknown as { full_name: string } | null)?.full_name || 'Unnamed teacher',
        },
      ]),
    ).values(),
  ];
  const rosterRows = roster.data ?? [];
  const activeIds = new Set(
    rosterRows
      .filter((r) => r.status === 'active')
      .map((r) => (r.students as unknown as { id: string } | null)?.id),
  );
  const candidates = (students.data ?? [])
    .filter((s) => !activeIds.has(s.id))
    .map((s) => ({ id: s.id, name: s.full_name, number: s.student_number }));
  const assignedSubjectIds = new Set((classSubjects.data ?? []).map((cs) => cs.subject_id));
  const assignable = (subjects.data ?? []).filter((s) => !assignedSubjectIds.has(s.id));
  const yearName = (years.data ?? []).find((y) => y.id === cls.academic_year_id)?.name ?? '';
  const activeCount = rosterRows.filter((r) => r.status === 'active').length;

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-2 -ml-2">
        <Link href="/classes">
          <ArrowLeft /> All classes
        </Link>
      </Button>
      <PageHeader
        title={cls.name}
        description={[
          yearName,
          cls.grade_level && `Grade ${cls.grade_level}`,
          cls.room && `Room ${cls.room}`,
        ]
          .filter(Boolean)
          .join(' · ')}
        actions={
          <>
            <Button asChild variant="outline">
              <Link href={`/attendance?class=${cls.id}`}>
                <ClipboardCheck /> Attendance
              </Link>
            </Button>
            {isAdmin && <ClassStatusButton classId={cls.id} status={cls.status} />}
            <StatusBadge status={cls.status} />
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Active students" value={activeCount} />
        <StatCard
          label="Subjects"
          value={(classSubjects.data ?? []).length}
          icon={<BookOpenCheck />}
        />
        <StatCard label="Academic year" value={yearName || '—'} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_1.2fr]">
        <div className="grid content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Class details</CardTitle>
              <CardDescription>
                {isAdmin
                  ? 'Edit the class information.'
                  : 'Only school administrators can change class details.'}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isAdmin ? (
                <ClassForm
                  classId={cls.id}
                  years={(years.data ?? []).map((y) => ({ id: y.id, label: y.name }))}
                  teachers={teacherOptions.map((t) => ({ id: t.id, label: t.label }))}
                  defaults={{
                    academicYearId: cls.academic_year_id,
                    name: cls.name,
                    gradeLevel: cls.grade_level ?? '',
                    section: cls.section ?? '',
                    room: cls.room ?? '',
                    capacity: cls.capacity ? String(cls.capacity) : '',
                    homeroomTeacherId: cls.homeroom_teacher_id ?? '',
                  }}
                />
              ) : (
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <dt className="text-muted-foreground">Grade</dt>
                  <dd>{cls.grade_level ?? '—'}</dd>
                  <dt className="text-muted-foreground">Section</dt>
                  <dd>{cls.section ?? '—'}</dd>
                  <dt className="text-muted-foreground">Room</dt>
                  <dd>{cls.room ?? '—'}</dd>
                  <dt className="text-muted-foreground">Created</dt>
                  <dd>{formatDate(cls.created_at)}</dd>
                </dl>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Enrol students</CardTitle>
              <CardDescription>
                Choose active students from the roster. Withdrawn students are re-enrolled, not
                duplicated.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <EnrollForm classId={cls.id} candidates={candidates} />
            </CardContent>
          </Card>
        </div>

        <div className="grid content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Roster</CardTitle>
              <CardDescription>
                Withdrawn students keep their grades and attendance history.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {rosterRows.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    title="No students enrolled"
                    description="Use the enrol form to add students from the roster."
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Student</TableHead>
                        <TableHead>Since</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">
                          <span className="sr-only">Actions</span>
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rosterRows.map((r) => {
                        const s = r.students as unknown as {
                          id: string;
                          full_name: string;
                          student_number: string | null;
                        } | null;
                        return (
                          <TableRow key={r.id}>
                            <TableCell>
                              {s ? (
                                <Link
                                  href={`/students/${s.id}`}
                                  className="font-medium hover:underline"
                                >
                                  {s.full_name}
                                </Link>
                              ) : (
                                '—'
                              )}
                              {s?.student_number && (
                                <p className="text-muted-foreground text-xs">{s.student_number}</p>
                              )}
                            </TableCell>
                            <TableCell className="text-muted-foreground text-sm whitespace-nowrap">
                              {formatDate(r.enrolled_on)}
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant={r.status === 'active' ? 'success' : 'secondary'}
                                className="capitalize"
                              >
                                {r.status}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              <EnrollmentRowActions enrollmentId={r.id} status={r.status} />
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Subjects and teachers</CardTitle>
              <CardDescription>
                Open a subject&apos;s gradebook to enter grades. Each subject has its own categories
                and weights.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-5">
              {(classSubjects.data ?? []).length === 0 ? (
                <EmptyState
                  title="No subjects yet"
                  description={
                    isAdmin
                      ? 'Assign a subject below.'
                      : 'Your administrator has not assigned subjects to this class yet.'
                  }
                />
              ) : (
                <ul className="divide-y">
                  {(classSubjects.data ?? []).map((cs) => {
                    const subject = cs.subjects as unknown as {
                      name: string;
                      color: string;
                    } | null;
                    const teacher = (cs.teacher_assignments ?? [])[0];
                    const teacherName =
                      (teacher?.profiles as unknown as { full_name: string } | null)?.full_name ??
                      '';
                    return (
                      <li
                        key={cs.id}
                        className="grid gap-3 py-3 sm:grid-cols-[1fr_auto] sm:items-center"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className="size-2.5 shrink-0 rounded-full"
                            style={{ background: subject?.color ?? '#6366f1' }}
                            aria-hidden
                          />
                          <div className="min-w-0">
                            <Link
                              href={`/gradebook/${cs.id}`}
                              className="font-medium hover:underline"
                            >
                              {subject?.name ?? 'Subject'}
                            </Link>
                            <p className="text-muted-foreground text-xs">
                              {teacherName ? `Teacher: ${teacherName}` : 'No teacher assigned'}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          {isAdmin && (
                            <TeacherSelect
                              classSubjectId={cs.id}
                              teachers={teacherOptions.map((t) => ({ id: t.id, label: t.label }))}
                              current={teacher?.teacher_id ?? ''}
                            />
                          )}
                          {isAdmin && (
                            <RemoveClassSubjectButton
                              classSubjectId={cs.id}
                              subject={subject?.name ?? 'subject'}
                            />
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
              {isAdmin &&
                (assignable.length > 0 ? (
                  <div className="bg-muted/30 rounded-xl border p-4">
                    <p className="mb-3 text-sm font-medium">Assign a subject</p>
                    <AssignSubjectForm
                      classId={cls.id}
                      subjects={assignable.map((s) => ({ id: s.id, label: s.name }))}
                      teachers={teacherOptions.map((t) => ({ id: t.id, label: t.label }))}
                    />
                  </div>
                ) : (
                  <p className="text-muted-foreground text-sm">
                    Every active subject is already assigned. Create more subjects from the Subjects
                    page.
                  </p>
                ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
