import Link from 'next/link';
import { School } from 'lucide-react';
import { requireContext } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { Button } from '@/components/ui/button';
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
import { Select } from '@/components/ui/input';
import { ClassForm, StatusBadge } from '@/features/curriculum/components/curriculum-forms';

export const metadata = { title: 'Classes' };

export default async function ClassesPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string }>;
}) {
  const params = await searchParams;
  const ctx = await requireContext({ allow: ['school_admin', 'teacher'] });
  const supabase = await createClient();
  const sid = ctx.school!.schoolId;
  const isAdmin = ctx.roles.includes('school_admin');

  const [years, teachers] = await Promise.all([
    supabase
      .from('academic_years')
      .select('id, name, is_current, status')
      .eq('school_id', sid)
      .neq('status', 'archived')
      .order('starts_on', { ascending: false }),
    isAdmin
      ? supabase
          .from('school_memberships')
          .select('user_id, role, profiles(full_name)')
          .eq('school_id', sid)
          .eq('status', 'active')
          .in('role', ['teacher', 'school_admin'])
      : Promise.resolve({ data: [] }),
  ]);
  const yearList = years.data ?? [];
  const selectedYear =
    yearList.find((y) => y.id === params.year) ??
    yearList.find((y) => y.is_current) ??
    yearList[0] ??
    null;

  const { data: classes } = selectedYear
    ? await supabase
        .from('classes')
        .select(
          'id, name, grade_level, section, room, status, homeroom_teacher_id, class_enrollments(status), class_subjects(id)',
        )
        .eq('school_id', sid)
        .eq('academic_year_id', selectedYear.id)
        .order('name')
    : { data: [] };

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
  const teacherName = new Map(teacherOptions.map((t) => [t.id, t.label]));

  return (
    <>
      <PageHeader
        title="Classes"
        description="Rosters, subjects and teachers for each class."
        actions={
          selectedYear ? (
            <form method="get" className="flex items-center gap-2">
              <label htmlFor="yearPick" className="text-muted-foreground text-sm">
                Year
              </label>
              <Select
                id="yearPick"
                name="year"
                defaultValue={selectedYear.id}
                className="h-9 w-auto"
              >
                {yearList.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.name}
                    {y.is_current ? ' (current)' : ''}
                  </option>
                ))}
              </Select>
              <Button type="submit" variant="outline" size="sm">
                Show
              </Button>
            </form>
          ) : null
        }
      />

      {!selectedYear && (
        <EmptyState
          icon={<School />}
          title="No academic year yet"
          description={
            isAdmin
              ? 'Create an academic year in School settings before adding classes.'
              : 'Your school administrator has not created an academic year yet.'
          }
          action={
            isAdmin ? (
              <Button asChild variant="outline">
                <Link href="/schools">Open school settings</Link>
              </Button>
            ) : undefined
          }
        />
      )}

      {selectedYear && isAdmin && (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle className="text-base">Create a class in {selectedYear.name}</CardTitle>
            <CardDescription>Class names must be unique within an academic year.</CardDescription>
          </CardHeader>
          <CardContent>
            <ClassForm
              years={yearList.map((y) => ({ id: y.id, label: y.name }))}
              teachers={teacherOptions.map((t) => ({ id: t.id, label: t.label }))}
              defaults={{
                academicYearId: selectedYear.id,
                name: '',
                gradeLevel: '',
                section: '',
                room: '',
                capacity: '',
                homeroomTeacherId: '',
              }}
            />
          </CardContent>
        </Card>
      )}

      {selectedYear && (
        <Card>
          <CardContent className="p-0">
            {(classes ?? []).length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<School />}
                  title={`No classes in ${selectedYear.name}`}
                  description={
                    isAdmin
                      ? 'Create a class above, then add students and subjects.'
                      : 'Classes appear here once your school adds them.'
                  }
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Class</TableHead>
                      <TableHead>Homeroom</TableHead>
                      <TableHead className="text-right">Students</TableHead>
                      <TableHead className="text-right">Subjects</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">
                        <span className="sr-only">Open</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(classes ?? []).map((c) => (
                      <TableRow key={c.id}>
                        <TableCell>
                          <Link href={`/classes/${c.id}`} className="font-medium hover:underline">
                            {c.name}
                          </Link>
                          <p className="text-muted-foreground text-xs">
                            {[
                              c.grade_level && `Grade ${c.grade_level}`,
                              c.section,
                              c.room && `Room ${c.room}`,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        </TableCell>
                        <TableCell className="text-muted-foreground text-sm">
                          {c.homeroom_teacher_id
                            ? (teacherName.get(c.homeroom_teacher_id) ?? 'Teacher')
                            : 'Not set'}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {(c.class_enrollments ?? []).filter((e) => e.status === 'active').length}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {(c.class_subjects ?? []).length}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={c.status} />
                        </TableCell>
                        <TableCell className="text-right">
                          <Button asChild size="sm" variant="ghost">
                            <Link href={`/classes/${c.id}`}>Open</Link>
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </>
  );
}
