import { requireContext } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { addDays, todayInZone } from '@/lib/calculations/dates';
import { formatPercent } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState, PageHeader } from '@/components/ui/feedback';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { BarChartCard, LineChartCard } from '@/components/charts/charts';

export const metadata = { title: 'Analytics' };

const WEEKS = 12;

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ term?: string; class?: string; cs?: string }>;
}) {
  const sp = await searchParams;
  const ctx = await requireContext({ allow: ['school_admin', 'teacher', 'student'] });
  const supabase = await createClient();
  const sid = ctx.school!.schoolId;
  const isStaff = ctx.roles.includes('teacher') || ctx.roles.includes('school_admin');

  const [{ data: school }, { data: terms }] = await Promise.all([
    supabase.from('schools').select('timezone').eq('id', sid).maybeSingle(),
    supabase
      .from('academic_terms')
      .select('id, name, is_current, starts_on')
      .eq('school_id', sid)
      .order('starts_on'),
  ]);
  const timeZone = school?.timezone ?? 'UTC';

  if (!isStaff) {
    // Students see their own published term results. School-wide averages are staff-only.
    const { data: rows } = await supabase
      .from('term_grades')
      .select('percentage, class_subjects(subjects(name))')
      .order('created_at', { ascending: false })
      .limit(200);
    const seen = new Set<string>();
    const data = (rows ?? [])
      .filter((r) => {
        const name =
          (r.class_subjects as unknown as { subjects: { name: string } | null } | null)?.subjects
            ?.name ?? 'Subject';
        if (seen.has(name)) return false;
        seen.add(name);
        return r.percentage !== null;
      })
      .map((r) => ({
        label:
          (r.class_subjects as unknown as { subjects: { name: string } | null } | null)?.subjects
            ?.name ?? 'Subject',
        value: Number(r.percentage),
      }));
    return (
      <div className="grid gap-6">
        <PageHeader title="Analytics" description="Your latest published grade in each subject." />
        <BarChartCard
          title="Your term grades"
          description="Only grades your teachers have published are shown."
          data={data}
          valueLabel="Percent"
          emptyText="No published term grades yet."
        />
      </div>
    );
  }

  const termId =
    (terms ?? []).find((t) => t.id === sp.term)?.id ??
    (terms ?? []).find((t) => t.is_current)?.id ??
    null;
  const { data: classes } = await supabase
    .from('classes')
    .select('id, name')
    .eq('school_id', sid)
    .eq('status', 'active')
    .order('name');
  const classId = (classes ?? []).find((c) => c.id === sp.class)?.id ?? null;

  const termArgs = termId ? { p_term_id: termId } : {};
  const [{ data: averages, error: avgError }, { data: distribution, error: distError }] =
    await Promise.all([
      supabase.rpc('analytics_subject_averages', {
        p_school_id: sid,
        ...termArgs,
        ...(classId ? { p_class_id: classId } : {}),
      }),
      supabase.rpc('analytics_grade_distribution', { p_school_id: sid, ...termArgs }),
    ]);

  const averageBars = (averages ?? [])
    .filter((a) => a.avg_percent !== null)
    .map((a) => ({ label: `${a.subject_name} · ${a.class_name}`, value: Number(a.avg_percent) }));
  const distributionBars = (distribution ?? []).map((d) => ({
    label: d.bucket,
    value: Number(d.results),
  }));

  let attendanceSeries: { week: string; rate: number }[] = [];
  let attendanceError = false;
  if (classId) {
    const today = todayInZone(timeZone);
    const { data: weeks, error } = await supabase.rpc('analytics_attendance_by_week', {
      p_school_id: sid,
      p_class_id: classId,
      p_from: addDays(today, -7 * WEEKS),
      p_to: today,
    });
    attendanceError = !!error;
    attendanceSeries = (weeks ?? []).map((w) => {
      const counted = Number(w.present) + Number(w.late) + Number(w.absent);
      return {
        week: w.week_start,
        rate:
          counted === 0
            ? 0
            : Math.round(((Number(w.present) + Number(w.late)) / counted) * 1000) / 10,
      };
    });
  }

  const classSubjectId = sp.cs && /^[0-9a-f-]{36}$/i.test(sp.cs) ? sp.cs : null;
  const { data: assignmentStats } = classSubjectId
    ? await supabase.rpc('analytics_assignment_stats', { p_class_subject_id: classSubjectId })
    : { data: null };

  const { data: classSubjectOptions } = await supabase
    .from('class_subjects')
    .select('id, classes(name), subjects(name)')
    .eq('school_id', sid)
    .order('created_at');

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Analytics"
        description="Results and attendance across your school. Averages use published grades only."
      />

      <form method="get" className="flex flex-wrap items-end gap-3" aria-label="Analytics filters">
        <div className="grid gap-1">
          <label htmlFor="term" className="text-muted-foreground text-xs font-medium">
            Term
          </label>
          <Select id="term" name="term" defaultValue={termId ?? ''} className="h-9 w-48">
            <option value="">All terms</option>
            {(terms ?? []).map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="grid gap-1">
          <label htmlFor="class" className="text-muted-foreground text-xs font-medium">
            Class (for attendance)
          </label>
          <Select id="class" name="class" defaultValue={classId ?? ''} className="h-9 w-48">
            <option value="">Choose a class</option>
            {(classes ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="grid gap-1">
          <label htmlFor="cs" className="text-muted-foreground text-xs font-medium">
            Subject (for assignment stats)
          </label>
          <Select id="cs" name="cs" defaultValue={classSubjectId ?? ''} className="h-9 w-64">
            <option value="">Choose a subject</option>
            {(classSubjectOptions ?? []).map((cs) => (
              <option key={cs.id} value={cs.id}>
                {(cs.classes as unknown as { name: string } | null)?.name ?? 'Class'} ·{' '}
                {(cs.subjects as unknown as { name: string } | null)?.name ?? 'Subject'}
              </option>
            ))}
          </Select>
        </div>
        <Button type="submit" variant="outline" size="sm">
          Apply
        </Button>
      </form>

      {(avgError || distError) && (
        <p role="alert" className="text-destructive text-sm">
          Some analytics could not be loaded. Refresh to try again.
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <BarChartCard
          title="Average by subject"
          description="Mean of published results, as a percentage."
          data={averageBars}
          valueLabel="Average %"
          emptyText="No published results for this filter."
        />
        <BarChartCard
          title="Grade distribution"
          description="How many published results fall in each band."
          data={distributionBars}
          valueLabel="Results"
          emptyText="No published results for this filter."
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Weekly attendance</CardTitle>
          <CardDescription>
            Present or late as a share of recorded days, over the last {WEEKS} weeks.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!classId ? (
            <EmptyState
              title="Choose a class"
              description="Pick a class above to see its weekly attendance."
            />
          ) : attendanceError ? (
            <p role="alert" className="text-destructive text-sm">
              Attendance could not be loaded for this class.
            </p>
          ) : (
            <LineChartCard
              title="Attendance rate"
              data={attendanceSeries.map((s) => ({ week: s.week, rate: s.rate }))}
              xKey="week"
              series={[{ key: 'rate', label: 'Attendance rate', color: 'var(--chart-1)' }]}
              yDomain={[0, 100]}
              valueSuffix="%"
              emptyText="No attendance recorded in this period."
            />
          )}
        </CardContent>
      </Card>

      {classSubjectId && (
        <Card>
          <CardHeader>
            <CardTitle>Assignment results</CardTitle>
            <CardDescription>
              Average and completion for each assignment in this subject.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {(assignmentStats ?? []).length === 0 ? (
              <p className="text-muted-foreground text-sm">No assignments for this subject yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Assignment</TableHead>
                      <TableHead>Average</TableHead>
                      <TableHead>Graded</TableHead>
                      <TableHead>Missing</TableHead>
                      <TableHead>Enrolled</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(assignmentStats ?? []).map((a) => (
                      <TableRow key={a.assignment_id}>
                        <TableCell className="font-medium">{a.title}</TableCell>
                        <TableCell className="tabular-nums">
                          {a.avg_percent === null ? '—' : formatPercent(Number(a.avg_percent))}
                        </TableCell>
                        <TableCell className="tabular-nums">{Number(a.graded)}</TableCell>
                        <TableCell className="tabular-nums">{Number(a.missing)}</TableCell>
                        <TableCell className="tabular-nums">{Number(a.enrolled)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
