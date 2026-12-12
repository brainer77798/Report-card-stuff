import Link from 'next/link';
import { ArrowRight, Table2 } from 'lucide-react';
import { requireContext } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState, PageHeader } from '@/components/ui/feedback';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export const metadata = { title: 'Gradebook' };

export default async function GradebookPage() {
  const ctx = await requireContext({ allow: ['school_admin', 'teacher'] });
  const supabase = await createClient();
  const sid = ctx.school!.schoolId;
  const isAdmin = ctx.roles.includes('school_admin');

  const { data } = await supabase
    .from('class_subjects')
    .select(
      'id, calc_method, classes(name, academic_years(name)), subjects(name, color), teacher_assignments(teacher_id)',
    )
    .eq('school_id', sid)
    .order('created_at');

  // Teachers only see the class subjects they teach; school admins see every class subject in the school.
  const rows = (data ?? []).filter(
    (r) => isAdmin || r.teacher_assignments.some((t) => t.teacher_id === ctx.user.id),
  );

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Gradebook"
        description="Choose a class and subject to enter grades, manage categories, and publish results."
      />

      {rows.length === 0 ? (
        <EmptyState
          icon={<Table2 className="size-5" />}
          title="No gradebooks yet"
          description={
            isAdmin
              ? 'Assign a subject to a class to create its gradebook.'
              : 'You have no class subjects assigned yet. Your school administrator assigns them.'
          }
          action={
            isAdmin ? (
              <Button asChild variant="outline">
                <Link href="/classes">Go to classes</Link>
              </Button>
            ) : null
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Class</TableHead>
                <TableHead>Subject</TableHead>
                <TableHead>Year</TableHead>
                <TableHead>Calculation</TableHead>
                <TableHead className="text-right">Open</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const cls = r.classes as unknown as {
                  name: string;
                  academic_years: { name: string } | null;
                } | null;
                const subject = r.subjects as unknown as { name: string; color: string } | null;
                return (
                  <TableRow key={r.id}>
                    <TableCell className="font-medium">{cls?.name ?? '—'}</TableCell>
                    <TableCell>
                      <span className="inline-flex items-center gap-2">
                        <span
                          className="size-2.5 rounded-full"
                          style={{ background: subject?.color ?? '#6366f1' }}
                          aria-hidden
                        />
                        {subject?.name ?? '—'}
                      </span>
                    </TableCell>
                    <TableCell>{cls?.academic_years?.name ?? '—'}</TableCell>
                    <TableCell>
                      <Badge variant="secondary">
                        {r.calc_method === 'average_percent' ? 'Average percent' : 'Total points'}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/gradebook/${r.id}`}>
                          Open <ArrowRight />
                        </Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
