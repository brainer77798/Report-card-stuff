import { requireContext } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { formatDateTime } from '@/lib/utils';
import { can } from '@/lib/permissions';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/feedback';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ReportForm, type Option } from '@/features/reports/components/report-form';

export const metadata = { title: 'Reports' };

export default async function ReportsPage() {
  const ctx = await requireContext({ allow: ['school_admin', 'teacher', 'student'] });
  const supabase = await createClient();
  const sid = ctx.school!.schoolId;
  const staff = can(ctx.roles, 'reports.staff');

  const [{ data: school }, { data: history }] = await Promise.all([
    supabase.from('schools').select('timezone').eq('id', sid).maybeSingle(),
    supabase
      .from('report_exports')
      .select('id, report_kind, format, row_count, created_at')
      .order('created_at', { ascending: false })
      .limit(10),
  ]);
  const timeZone = school?.timezone ?? 'UTC';

  let classSubjects: Option[] = [];
  let classes: Option[] = [];
  let terms: Option[] = [];
  let students: Option[] = [];

  if (staff) {
    const [{ data: cs }, { data: cl }, { data: tm }, { data: st }] = await Promise.all([
      supabase
        .from('class_subjects')
        .select('id, classes(name), subjects(name)')
        .eq('school_id', sid)
        .order('created_at'),
      supabase
        .from('classes')
        .select('id, name')
        .eq('school_id', sid)
        .eq('status', 'active')
        .order('name'),
      supabase.from('academic_terms').select('id, name').eq('school_id', sid).order('starts_on'),
      supabase
        .from('students')
        .select('id, full_name, student_number')
        .eq('school_id', sid)
        .eq('status', 'active')
        .order('full_name')
        .limit(1000),
    ]);
    classSubjects = (cs ?? []).map((c) => ({
      id: c.id,
      label: `${(c.classes as unknown as { name: string } | null)?.name ?? 'Class'} · ${(c.subjects as unknown as { name: string } | null)?.name ?? 'Subject'}`,
    }));
    classes = (cl ?? []).map((c) => ({ id: c.id, label: c.name }));
    terms = (tm ?? []).map((t) => ({ id: t.id, label: t.name }));
    students = (st ?? []).map((s) => ({
      id: s.id,
      label: s.student_number ? `${s.full_name} (${s.student_number})` : s.full_name,
    }));
  } else {
    // Students can only request their own report card; the list contains just their linked student records.
    const { data: own } = await supabase
      .from('students')
      .select('id, full_name')
      .eq('user_id', ctx.user.id);
    students = (own ?? []).map((s) => ({ id: s.id, label: s.full_name }));
  }

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Reports"
        description={
          staff
            ? 'Export class, subject and term reports as PDF, Excel or CSV.'
            : 'Download your report card as PDF, Excel or CSV.'
        }
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Card>
          <CardHeader>
            <CardTitle>New report</CardTitle>
            <CardDescription>
              Reports contain only what you are allowed to see. Grade reports are calculated from
              published work and are not the same as published term grades.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ReportForm
              staff={staff}
              classSubjects={classSubjects}
              classes={classes}
              terms={terms}
              students={students}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Recent exports</CardTitle>
            <CardDescription>The last ten reports generated at your school.</CardDescription>
          </CardHeader>
          <CardContent>
            {(history ?? []).length === 0 ? (
              <p className="text-muted-foreground text-sm">No exports yet.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Report</TableHead>
                    <TableHead>When</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(history ?? []).map((h) => (
                    <TableRow key={h.id}>
                      <TableCell className="text-sm">
                        <span className="block capitalize">
                          {h.report_kind.replaceAll('_', ' ')}
                        </span>
                        <span className="text-muted-foreground text-xs uppercase">
                          {h.format} · {h.row_count ?? 0} rows
                        </span>
                      </TableCell>
                      <TableCell className="text-muted-foreground text-xs">
                        {formatDateTime(h.created_at, timeZone)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
