import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { requireContext } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { summarizeAttendance } from '@/lib/calculations/attendance';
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
import {
  DeleteStudentButton,
  EditStudentForm,
  InviteStudentPanel,
} from '@/features/students/components/student-dialogs';
import { formatDate, formatPercent, cn } from '@/lib/utils';
import { uuidSchema } from '@/lib/validations/common';

export const metadata = { title: 'Student' };

export default async function StudentProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) notFound();
  const ctx = await requireContext({ allow: ['school_admin', 'teacher'] });
  const supabase = await createClient();
  const sid = ctx.school!.schoolId;

  const { data: student } = await supabase
    .from('students')
    .select('*')
    .eq('id', parsed.data)
    .eq('school_id', sid)
    .maybeSingle();
  if (!student) notFound();

  const [enrollments, results, attendance] = await Promise.all([
    supabase
      .from('class_enrollments')
      .select('id, status, enrolled_on, left_on, classes(id, name)')
      .eq('student_id', student.id)
      .order('enrolled_on', { ascending: false }),
    supabase
      .from('assessment_results')
      .select(
        'id, score, status, is_late, is_published, graded_at, assignments(id, title, max_points, class_subjects(subjects(name)))',
      )
      .eq('student_id', student.id)
      .order('graded_at', { ascending: false, nullsFirst: false })
      .limit(25),
    supabase.from('attendance_records').select('status').eq('student_id', student.id),
  ]);

  const summary = summarizeAttendance((attendance.data ?? []).map((r) => r.status));
  const isAdmin = ctx.roles.includes('school_admin');
  const resultRows = results.data ?? [];

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-2 -ml-2">
        <Link href="/students">
          <ArrowLeft /> All students
        </Link>
      </Button>
      <PageHeader
        title={student.full_name}
        description={
          [
            student.student_number && `Student number ${student.student_number}`,
            student.grade_level && `Grade ${student.grade_level}`,
          ]
            .filter(Boolean)
            .join(' · ') || 'Student record'
        }
        actions={
          <Badge
            variant={student.status === 'active' ? 'success' : 'secondary'}
            className="capitalize"
          >
            {student.status}
          </Badge>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Attendance rate"
          value={summary.rate === null ? '—' : formatPercent(summary.rate)}
          hint={`${summary.total} days recorded`}
        />
        <StatCard
          label="Active classes"
          value={(enrollments.data ?? []).filter((e) => e.status === 'active').length}
        />
        <StatCard
          label="Results recorded"
          value={resultRows.length}
          hint="Most recent 25 shown below"
        />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.1fr_1fr]">
        <div className="grid content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Details</CardTitle>
              <CardDescription>
                Changes are saved to the roster. Status &quot;withdrawn&quot; keeps all history.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <EditStudentForm
                studentId={student.id}
                defaults={{
                  fullName: student.full_name,
                  studentNumber: student.student_number ?? '',
                  email: student.email ?? '',
                  gradeLevel: student.grade_level ?? '',
                  enrollmentDate: student.enrollment_date,
                  status: student.status,
                }}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Account</CardTitle>
              <CardDescription>
                Students sign in with their own account after claiming this record.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <InviteStudentPanel studentId={student.id} linked={!!student.user_id} />
            </CardContent>
          </Card>

          {isAdmin && (
            <Card className="border-destructive/30">
              <CardHeader>
                <CardTitle className="text-destructive text-base">Danger zone</CardTitle>
                <CardDescription>
                  Permanent deletion removes grades, comments and attendance for this student.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <DeleteStudentButton studentId={student.id} name={student.full_name} />
              </CardContent>
            </Card>
          )}
        </div>

        <div className="grid content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Classes</CardTitle>
              <CardDescription>Enrolments are managed from each class page.</CardDescription>
            </CardHeader>
            <CardContent>
              {(enrollments.data ?? []).length === 0 ? (
                <EmptyState
                  title="Not enrolled in any class"
                  description="Open a class and add this student to its roster."
                  action={
                    <Button asChild variant="outline">
                      <Link href="/classes">View classes</Link>
                    </Button>
                  }
                />
              ) : (
                <ul className="divide-y">
                  {(enrollments.data ?? []).map((e) => {
                    const cls = e.classes as unknown as { id: string; name: string } | null;
                    return (
                      <li key={e.id} className="flex items-center justify-between gap-3 py-3">
                        {cls ? (
                          <Link href={`/classes/${cls.id}`} className="font-medium hover:underline">
                            {cls.name}
                          </Link>
                        ) : (
                          <span>Class</span>
                        )}
                        <div className="text-muted-foreground flex items-center gap-2 text-xs">
                          <span>Since {formatDate(e.enrolled_on)}</span>
                          <Badge
                            variant={e.status === 'active' ? 'success' : 'secondary'}
                            className="capitalize"
                          >
                            {e.status}
                          </Badge>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Recent results</CardTitle>
              <CardDescription>
                Ungraded or unpublished results are visible to staff only. Students see published
                results only.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {resultRows.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    title="No results yet"
                    description="Results appear once grades are entered in the gradebook."
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Assignment</TableHead>
                        <TableHead>Score</TableHead>
                        <TableHead>Visibility</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {resultRows.map((r) => {
                        const a = r.assignments as unknown as {
                          id: string;
                          title: string;
                          max_points: number;
                          class_subjects: { subjects: { name: string } | null } | null;
                        } | null;
                        const score =
                          r.status === 'graded' && r.score !== null
                            ? `${Number(r.score)} / ${Number(a?.max_points ?? 0)}`
                            : r.status === 'excused'
                              ? 'Excused'
                              : r.status === 'missing'
                                ? 'Missing'
                                : 'Pending';
                        return (
                          <TableRow key={r.id}>
                            <TableCell>
                              {a ? (
                                <Link
                                  href={`/assignments/${a.id}`}
                                  className="font-medium hover:underline"
                                >
                                  {a.title}
                                </Link>
                              ) : (
                                '—'
                              )}
                              <p className="text-muted-foreground text-xs">
                                {a?.class_subjects?.subjects?.name ?? ''}
                                {r.is_late ? ' · late' : ''}
                              </p>
                            </TableCell>
                            <TableCell
                              className={cn(
                                'tabular-nums',
                                r.status !== 'graded' && 'text-muted-foreground',
                              )}
                            >
                              {score}
                            </TableCell>
                            <TableCell>
                              <Badge variant={r.is_published ? 'success' : 'outline'}>
                                {r.is_published ? 'Published' : 'Staff only'}
                              </Badge>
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
        </div>
      </div>
    </>
  );
}
