import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  AlertTriangle,
  BookOpenCheck,
  CalendarDays,
  ClipboardCheck,
  GraduationCap,
  Inbox,
  Users,
} from 'lucide-react';
import { requireContext } from '@/lib/auth/session';
import { BarChartCard, LineChartCard } from '@/components/charts/charts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState, Notice, PageHeader, StatCard } from '@/components/ui/feedback';
import { formatDateTime, formatPercent } from '@/lib/utils';
import {
  loadAdminOverview,
  loadPlatformOverview,
  loadStudentOverview,
  loadTeacherOverview,
} from '@/features/dashboard/loaders';

export const metadata = { title: 'Dashboard' };

const PROGRESS_LABEL: Record<string, string> = {
  not_started: 'Not started',
  in_progress: 'In progress',
  submitted: 'Submitted',
  completed: 'Completed',
};

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ denied?: string; view?: string }>;
}) {
  const params = await searchParams;
  // Platform administrators may have no school yet; they get the platform view rather than a school redirect.
  const ctx = await requireContext({ needSchool: false });
  if (!ctx.school && !ctx.isPlatformAdmin) redirect('/onboarding');
  const tz = ctx.school?.timezone ?? 'UTC';

  // Teachers who also administer a school see the teaching view by default and can switch.
  const isTeacher = ctx.roles.includes('teacher');
  const isAdmin = ctx.roles.includes('school_admin');
  const view = !ctx.school
    ? 'platform'
    : params.view === 'admin' && isAdmin
      ? 'admin'
      : params.view === 'teacher' && isTeacher
        ? 'teacher'
        : isTeacher
          ? 'teacher'
          : isAdmin
            ? 'admin'
            : 'student';

  const denied =
    params.denied === '1' ? (
      <Notice tone="warning">
        That page is not available to your role in this school. Showing your dashboard instead.
      </Notice>
    ) : null;

  const switcher =
    isTeacher && isAdmin ? (
      <div className="flex gap-2" role="group" aria-label="Dashboard view">
        <Button asChild variant={view === 'teacher' ? 'default' : 'outline'} size="sm">
          <Link href="/dashboard?view=teacher">Teaching view</Link>
        </Button>
        <Button asChild variant={view === 'admin' ? 'default' : 'outline'} size="sm">
          <Link href="/dashboard?view=admin">School view</Link>
        </Button>
      </div>
    ) : null;

  if (view === 'platform') {
    const overview = await loadPlatformOverview();
    return (
      <>
        <PageHeader
          title="Platform overview"
          description="Aggregate counts only. Platform staff cannot open student or grade records."
          actions={
            <Button asChild>
              <Link href="/schools">Manage schools</Link>
            </Button>
          }
        />
        {denied}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Schools"
            value={overview.totals.schools ?? 0}
            icon={<Inbox />}
            hint={`${overview.totals.active_schools ?? 0} active`}
          />
          <StatCard
            label="Verified users"
            value={overview.totals.verified_users ?? 0}
            icon={<Users />}
            hint={`${overview.totals.users ?? 0} accounts`}
          />
          <StatCard
            label="School administrators"
            value={overview.totals.school_admins ?? 0}
            icon={<ClipboardCheck />}
          />
          <StatCard
            label="Students on rosters"
            value={overview.totals.students ?? 0}
            icon={<GraduationCap />}
          />
        </div>
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>Recent schools</CardTitle>
            <CardDescription>The newest schools on the platform.</CardDescription>
          </CardHeader>
          <CardContent>
            {overview.schools.length === 0 ? (
              <EmptyState
                title="No schools yet"
                description="Create the first school to start onboarding administrators."
                action={
                  <Button asChild>
                    <Link href="/schools">Create a school</Link>
                  </Button>
                }
              />
            ) : (
              <ul className="divide-y">
                {overview.schools.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{s.name}</p>
                      <p className="text-muted-foreground text-xs">
                        Created {formatDateTime(s.createdAt)}
                      </p>
                    </div>
                    <Badge variant={s.status === 'active' ? 'success' : 'secondary'}>
                      {s.status}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </>
    );
  }

  if (view === 'admin') {
    const o = await loadAdminOverview(ctx);
    return (
      <>
        <PageHeader
          title={`Welcome, ${ctx.profile.full_name.split(' ')[0] || 'there'}`}
          description={`School overview for ${ctx.school!.name}.`}
          actions={switcher}
        />
        {denied}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Active students"
            value={o.counts.activeStudents}
            icon={<Users />}
            hint="On the roster"
          />
          <StatCard
            label="Active classes"
            value={o.counts.activeClasses}
            icon={<BookOpenCheck />}
          />
          <StatCard
            label="Teachers"
            value={o.counts.activeTeachers}
            icon={<GraduationCap />}
            hint={`${o.counts.pendingInvitations} invitations pending`}
          />
          <StatCard
            label="Awaiting publication"
            value={o.counts.awaitingPublication}
            icon={<AlertTriangle />}
            tone={o.counts.awaitingPublication > 0 ? 'warning' : 'default'}
            hint="Graded but not yet visible to students"
          />
        </div>
        <div className="mt-6 grid gap-6 xl:grid-cols-2">
          <BarChartCard
            title="Score distribution"
            description="Graded results by percentage band across the school."
            data={o.distribution}
            valueLabel="Results"
            emptyText="No graded results yet"
          />
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Subject averages</CardTitle>
              <CardDescription>
                Mean percentage of graded work per class and subject.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {o.subjectAverages.length === 0 ? (
                <EmptyState
                  title="No averages yet"
                  description="Averages appear once classes have graded work."
                />
              ) : (
                <ul className="grid gap-3">
                  {o.subjectAverages.map((s) => (
                    <li key={s.id} className="grid gap-1">
                      <div className="flex justify-between text-sm">
                        <span className="truncate">{s.label}</span>
                        <span className="font-medium tabular-nums">
                          {s.average === null ? '—' : formatPercent(s.average)}
                        </span>
                      </div>
                      <div className="bg-muted h-2 overflow-hidden rounded-full" aria-hidden>
                        <div
                          className="bg-primary h-full rounded-full"
                          style={{ width: `${Math.min(100, Math.max(0, s.average ?? 0))}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
        <Card className="mt-6">
          <CardHeader>
            <CardTitle className="text-base">Due in the next 7 days</CardTitle>
            <CardDescription>Published assignments and assessments.</CardDescription>
          </CardHeader>
          <CardContent>
            {o.upcoming.length === 0 ? (
              <EmptyState
                title="Nothing due this week"
                description="Upcoming deadlines will appear here."
              />
            ) : (
              <ul className="divide-y">
                {o.upcoming.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <div className="min-w-0">
                      <Link href={`/assignments/${a.id}`} className="font-medium hover:underline">
                        {a.title}
                      </Link>
                      <p className="text-muted-foreground text-xs">
                        {a.subjectName} · {a.className}
                      </p>
                    </div>
                    <span className="text-muted-foreground text-sm">
                      {formatDateTime(a.dueAt, tz)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </>
    );
  }

  if (view === 'teacher') {
    const t = await loadTeacherOverview(ctx);
    return (
      <>
        <PageHeader
          title={`Good to see you, ${ctx.profile.full_name.split(' ')[0] || 'there'}`}
          description="Your classes, deadlines and tasks for today."
          actions={switcher}
        />
        {denied}
        {t.attendanceMissing.length > 0 && (
          <Notice tone="warning">
            Attendance is not recorded yet today for{' '}
            {t.attendanceMissing.map((c, i) => (
              <span key={c.classId}>
                {i > 0 && ', '}
                <Link
                  className="font-medium underline underline-offset-2"
                  href={`/attendance?class=${c.classId}`}
                >
                  {c.className}
                </Link>
              </span>
            ))}
            .
          </Notice>
        )}
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <StatCard
            label="My classes"
            value={t.classes.length}
            icon={<BookOpenCheck />}
            hint="Class and subject pairs you teach"
          />
          <StatCard
            label="Recently due"
            value={t.recentlyDue}
            icon={<CalendarDays />}
            hint="Due in the last 14 days"
          />
          <StatCard
            label="Students"
            value={t.classes.reduce((s, c) => s + c.students, 0)}
            icon={<Users />}
            hint="Across your classes (with repeats)"
          />
        </div>
        <div className="mt-6 grid gap-6 xl:grid-cols-[1.2fr_1fr]">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">My classes</CardTitle>
              <CardDescription>
                Open a gradebook to enter grades and publish results.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {t.classes.length === 0 ? (
                <EmptyState
                  title="No classes assigned yet"
                  description="Your school administrator assigns subjects to classes. Once assigned, they appear here."
                />
              ) : (
                <ul className="grid gap-3 sm:grid-cols-2">
                  {t.classes.map((c) => (
                    <li key={c.classSubjectId}>
                      <Link
                        href={`/gradebook/${c.classSubjectId}`}
                        className="hover:border-primary/40 hover:bg-accent/40 block rounded-xl border p-4 transition-colors"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="size-2.5 rounded-full"
                            style={{ background: c.color }}
                            aria-hidden
                          />
                          <p className="font-medium">{c.subjectName}</p>
                        </div>
                        <p className="text-muted-foreground mt-1 text-sm">
                          {c.className} · {c.students} students
                        </p>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Upcoming deadlines</CardTitle>
              <CardDescription>
                Your assignments and assessments with the next due dates.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {t.upcoming.length === 0 ? (
                <EmptyState
                  title="No upcoming work"
                  description="Create an assignment from the Assignments page."
                  action={
                    <Button asChild variant="outline">
                      <Link href="/assignments">Go to assignments</Link>
                    </Button>
                  }
                />
              ) : (
                <ul className="divide-y">
                  {t.upcoming.map((a) => (
                    <li key={a.id} className="grid gap-0.5 py-3">
                      <div className="flex items-center justify-between gap-2">
                        <Link
                          href={`/assignments/${a.id}`}
                          className="truncate font-medium hover:underline"
                        >
                          {a.title}
                        </Link>
                        <Badge variant={a.status === 'published' ? 'success' : 'secondary'}>
                          {a.status}
                        </Badge>
                      </div>
                      <p className="text-muted-foreground text-xs">
                        {a.subjectName} · {a.className} ·{' '}
                        {a.dueAt ? formatDateTime(a.dueAt, tz) : 'No due date'}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
        <div className="mt-6">
          <BarChartCard
            title="Score distribution (school)"
            description="Graded results by percentage band."
            data={t.distribution}
            valueLabel="Results"
            emptyText="No graded results yet"
          />
        </div>
      </>
    );
  }

  // Student view
  const s = await loadStudentOverview(ctx);
  return (
    <>
      <PageHeader
        title={`Hi ${ctx.profile.full_name.split(' ')[0] || 'there'}`}
        description="Your upcoming work, latest results and attendance."
      />
      {denied}
      {!s.studentId && (
        <Notice tone="info">
          Your account is not linked to a student record yet. Ask your school to send you an
          invitation so your grades appear here.
        </Notice>
      )}
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Attendance rate"
          value={s.attendance.rate === null ? '—' : formatPercent(s.attendance.rate)}
          icon={<ClipboardCheck />}
          hint={`${s.attendance.total} days recorded`}
        />
        <StatCard
          label="Upcoming work"
          value={s.upcoming.length}
          icon={<BookOpenCheck />}
          hint="Published and not yet due"
        />
        <StatCard
          label="Latest grades"
          value={s.recentGrades.length}
          icon={<GraduationCap />}
          hint="Published to you"
        />
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Due soon</CardTitle>
            <CardDescription>Your next assignments.</CardDescription>
          </CardHeader>
          <CardContent>
            {s.upcoming.length === 0 ? (
              <EmptyState
                title="Nothing due"
                description="When your teacher publishes work, it shows up here."
              />
            ) : (
              <ul className="divide-y">
                {s.upcoming.map((a) => (
                  <li key={a.id} className="grid gap-1 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <Link
                        href={`/assignments/${a.id}`}
                        className="truncate font-medium hover:underline"
                      >
                        {a.title}
                      </Link>
                      <Badge variant="outline">{PROGRESS_LABEL[a.progress] ?? a.progress}</Badge>
                    </div>
                    <p className="text-muted-foreground text-xs">
                      {a.subjectName} · {a.dueAt ? formatDateTime(a.dueAt, tz) : 'No due date'}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent grades</CardTitle>
            <CardDescription>Only results your teacher has published appear here.</CardDescription>
          </CardHeader>
          <CardContent>
            {s.recentGrades.length === 0 ? (
              <EmptyState
                title="No published grades yet"
                description="Grades appear here once your teacher publishes them."
              />
            ) : (
              <ul className="divide-y">
                {s.recentGrades.map((g) => (
                  <li key={g.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{g.title}</p>
                      <p className="text-muted-foreground text-xs">
                        {g.subjectName}
                        {g.isLate ? ' · late' : ''}
                      </p>
                    </div>
                    <span className="shrink-0 font-semibold tabular-nums">
                      {g.status === 'excused'
                        ? 'Excused'
                        : g.status === 'missing'
                          ? 'Missing'
                          : g.score === null
                            ? '—'
                            : `${g.score} / ${g.maxPoints}`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <LineChartCard
          title="Grade trend"
          description="Your published percentages over time, by subject."
          data={s.gradeTrend}
          xKey="index"
          series={s.trendSeries}
          yDomain={[0, 100]}
          valueSuffix="%"
          emptyText="Not enough published grades yet"
        />
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Coming up</CardTitle>
            <CardDescription>From your planner.</CardDescription>
          </CardHeader>
          <CardContent>
            {s.events.length === 0 ? (
              <EmptyState
                icon={<CalendarDays />}
                title="Nothing planned"
                description="Events from your planner will appear here."
                action={
                  <Button asChild variant="outline">
                    <Link href="/planner">Open planner</Link>
                  </Button>
                }
              />
            ) : (
              <ul className="divide-y">
                {s.events.map((e) => (
                  <li key={e.id} className="flex items-center justify-between gap-2 py-3">
                    <span className="truncate font-medium">{e.title}</span>
                    <span className="text-muted-foreground shrink-0 text-xs">
                      {e.allDay
                        ? formatDateTime(e.startsAt, tz).split(',')[0]
                        : formatDateTime(e.startsAt, tz)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
