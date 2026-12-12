import Link from 'next/link';
import { CalendarCheck } from 'lucide-react';
import { requireContext } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { addDays, todayInZone } from '@/lib/calculations/dates';
import { summarizeAttendance, type AttendanceStatus } from '@/lib/calculations/attendance';
import { formatDate, formatPercent } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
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
import { Badge } from '@/components/ui/badge';
import {
  AttendanceForm,
  type RegisterStudent,
} from '@/features/attendance/components/attendance-form';

export const metadata = { title: 'Attendance' };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const STUDENT_LOOKBACK_DAYS = 60;

export default async function AttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ class?: string; date?: string }>;
}) {
  const sp = await searchParams;
  const ctx = await requireContext({ allow: ['school_admin', 'teacher', 'student'] });
  const supabase = await createClient();
  const sid = ctx.school!.schoolId;
  const isStaff = ctx.roles.includes('teacher') || ctx.roles.includes('school_admin');

  const { data: school } = await supabase
    .from('schools')
    .select('timezone')
    .eq('id', sid)
    .maybeSingle();
  const timeZone = school?.timezone ?? 'UTC';
  const today = todayInZone(timeZone);

  if (!isStaff) {
    // RLS limits attendance rows to the student's own records.
    const since = addDays(today, -STUDENT_LOOKBACK_DAYS);
    const { data: records } = await supabase
      .from('attendance_records')
      .select('attendance_date, status, note, class_id, classes(name)')
      .gte('attendance_date', since)
      .lte('attendance_date', today)
      .order('attendance_date', { ascending: false });
    const rows = records ?? [];
    const summary = summarizeAttendance(rows.map((r) => r.status as AttendanceStatus));
    return (
      <div className="grid gap-6">
        <PageHeader
          title="Attendance"
          description={`Your register entries for the last ${STUDENT_LOOKBACK_DAYS} days.`}
        />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Attendance rate"
            value={summary.rate === null ? '—' : formatPercent(summary.rate)}
            hint="Late counts as present"
            tone={summary.rate !== null && summary.rate < 0.9 ? 'warning' : 'default'}
          />
          <StatCard label="Present" value={summary.present} />
          <StatCard label="Late" value={summary.late} />
          <StatCard
            label="Absent"
            value={summary.absent}
            tone={summary.absent > 0 ? 'danger' : 'default'}
          />
        </div>
        {rows.length === 0 ? (
          <EmptyState
            icon={<CalendarCheck className="size-5" />}
            title="No attendance recorded"
            description="Entries appear here after your teachers save a register."
          />
        ) : (
          <div className="overflow-x-auto rounded-xl border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Class</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Note</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r, i) => (
                  <TableRow key={`${r.attendance_date}-${r.class_id}-${i}`}>
                    <TableCell>{formatDate(r.attendance_date, { dateStyle: 'medium' })}</TableCell>
                    <TableCell>
                      {(r.classes as unknown as { name: string } | null)?.name ?? '—'}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          r.status === 'absent'
                            ? 'destructive'
                            : r.status === 'late'
                              ? 'warning'
                              : 'secondary'
                        }
                        className="capitalize"
                      >
                        {r.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{r.note ?? ''}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    );
  }

  const isAdmin = ctx.roles.includes('school_admin');
  const [{ data: classes }, { data: subjectLinks }] = await Promise.all([
    supabase
      .from('classes')
      .select('id, name, homeroom_teacher_id, status')
      .eq('school_id', sid)
      .eq('status', 'active')
      .order('name'),
    supabase
      .from('class_subjects')
      .select('class_id, teacher_assignments(teacher_id)')
      .eq('school_id', sid),
  ]);
  // Teachers register attendance for classes they teach or are homeroom for; school admins see every class.
  const taughtClassIds = new Set(
    (subjectLinks ?? [])
      .filter((l) => l.teacher_assignments.some((t) => t.teacher_id === ctx.user.id))
      .map((l) => l.class_id),
  );
  const ownClasses = (classes ?? []).filter(
    (c) => isAdmin || c.homeroom_teacher_id === ctx.user.id || taughtClassIds.has(c.id),
  );

  const classId = ownClasses.find((c) => c.id === sp.class)?.id ?? ownClasses[0]?.id ?? null;
  const date = sp.date && DATE_RE.test(sp.date) ? sp.date : today;

  if (!classId) {
    return (
      <div className="grid gap-6">
        <PageHeader title="Attendance" description="Record a register for each class." />
        <EmptyState
          icon={<CalendarCheck className="size-5" />}
          title="No classes to register"
          description="You will see your classes here once you teach one or are assigned as a homeroom teacher."
        />
      </div>
    );
  }

  const [{ data: enrolments }, { data: existing }] = await Promise.all([
    supabase
      .from('class_enrollments')
      .select('students(id, full_name, student_number)')
      .eq('class_id', classId)
      .eq('status', 'active'),
    supabase
      .from('attendance_records')
      .select('student_id, status, note')
      .eq('class_id', classId)
      .eq('attendance_date', date),
  ]);
  const existingByStudent = new Map((existing ?? []).map((e) => [e.student_id, e]));
  const roster: RegisterStudent[] = (enrolments ?? [])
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
    .map((s) => {
      const rec = existingByStudent.get(s.id);
      return {
        id: s.id,
        name: s.full_name,
        number: s.student_number,
        recorded: !!rec,
        status: (rec?.status as RegisterStudent['status'] | undefined) ?? 'present',
        note: rec?.note ?? '',
      };
    });
  const summary = summarizeAttendance(roster.filter((r) => r.recorded).map((r) => r.status));
  const className = ownClasses.find((c) => c.id === classId)?.name ?? 'Class';

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Attendance"
        description="Record who is present. Changes are saved for the whole register at once."
      />

      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <form method="get" className="contents" aria-label="Choose class and date">
          <div className="grid gap-1">
            <label htmlFor="class" className="text-muted-foreground text-xs font-medium">
              Class
            </label>
            <Select id="class" name="class" defaultValue={classId}>
              {ownClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-1">
            <label htmlFor="date" className="text-muted-foreground text-xs font-medium">
              Date
            </label>
            <Input id="date" name="date" type="date" defaultValue={date} max={today} />
          </div>
          <Button type="submit" variant="outline">
            Show register
          </Button>
        </form>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Recorded"
          value={`${summary.total} of ${roster.length}`}
          hint={formatDate(date, { dateStyle: 'full' })}
        />
        <StatCard
          label="Attendance rate"
          value={summary.rate === null ? '—' : formatPercent(summary.rate)}
          hint="Late counts as present; excused is not counted"
        />
        <StatCard
          label="Absent"
          value={summary.absent}
          tone={summary.absent > 0 ? 'danger' : 'default'}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{className}</CardTitle>
          <CardDescription>{roster.length} active students</CardDescription>
        </CardHeader>
        <CardContent>
          <AttendanceForm
            key={`${classId}-${date}`}
            classId={classId}
            date={date}
            students={roster}
          />
        </CardContent>
      </Card>

      <p className="text-muted-foreground text-xs">
        Looking for a different day? Pick a date above.{' '}
        <Link href="/analytics" className="underline">
          Analytics
        </Link>{' '}
        shows weekly trends.
      </p>
    </div>
  );
}
