import Link from 'next/link';
import { CheckCircle2, Users } from 'lucide-react';
import { requireContext } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState, PageHeader } from '@/components/ui/feedback';
import { Pagination, PAGE_SIZE } from '@/components/ui/pagination';
import { SearchInput } from '@/components/ui/search-input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  NewStudentDialog,
  ImportStudentsDialog,
} from '@/features/students/components/student-dialogs';
import { cn } from '@/lib/utils';
import { safeSearch } from '@/lib/search';

export const metadata = { title: 'Students' };

const STATUSES = ['active', 'inactive', 'graduated', 'withdrawn'] as const;

export default async function StudentsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; page?: string }>;
}) {
  const params = await searchParams;
  const ctx = await requireContext({ allow: ['school_admin', 'teacher'] });
  const supabase = await createClient();
  const sid = ctx.school!.schoolId;

  const q = safeSearch(params.q);
  const status = STATUSES.find((s) => s === params.status);
  const page = Math.max(1, Number.parseInt(params.page ?? '1', 10) || 1);
  const from = (page - 1) * PAGE_SIZE;

  let query = supabase
    .from('students')
    .select(
      'id, full_name, student_number, grade_level, status, user_id, class_enrollments(status, classes(name))',
      { count: 'exact' },
    )
    .eq('school_id', sid);
  if (status) query = query.eq('status', status);
  if (q) query = query.or(`full_name.ilike.%${q}%,student_number.ilike.%${q}%`);
  const {
    data: rows,
    count,
    error,
  } = await query.order('full_name').range(from, from + PAGE_SIZE - 1);

  const tabHref = (s?: string) => {
    const search = new URLSearchParams();
    if (q) search.set('q', q);
    if (s) search.set('status', s);
    const qs = search.toString();
    return qs ? `/students?${qs}` : '/students';
  };

  return (
    <>
      <PageHeader
        title="Students"
        description="The school roster. Students can be enrolled in classes before they have an account."
        actions={
          <>
            <ImportStudentsDialog />
            <NewStudentDialog />
          </>
        }
      />

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <nav aria-label="Filter by status" className="flex flex-wrap gap-1.5">
          {[undefined, ...STATUSES].map((s) => (
            <Link
              key={s ?? 'all'}
              href={tabHref(s)}
              aria-current={status === s ? 'page' : undefined}
              className={cn(
                'rounded-full border px-3 py-1 text-sm capitalize transition-colors',
                status === s
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'text-muted-foreground hover:bg-accent',
              )}
            >
              {s ?? 'All'}
            </Link>
          ))}
        </nav>
        <SearchInput placeholder="Search by name or number" />
      </div>

      {error && (
        <p role="alert" className="text-destructive text-sm">
          The roster could not be loaded. Refresh the page to try again.
        </p>
      )}

      <Card>
        <CardContent className="p-0">
          {(rows ?? []).length === 0 && !error ? (
            <div className="p-6">
              <EmptyState
                icon={<Users />}
                title={q || status ? 'No students match these filters' : 'No students yet'}
                description={
                  q || status
                    ? 'Try a different search or status.'
                    : 'Add students one at a time or import a CSV file to build the roster.'
                }
                action={
                  !q && !status ? (
                    <NewStudentDialog />
                  ) : (
                    <Button asChild variant="outline">
                      <Link href="/students">Clear filters</Link>
                    </Button>
                  )
                }
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Number</TableHead>
                    <TableHead>Grade</TableHead>
                    <TableHead>Classes</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Account</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(rows ?? []).map((s) => {
                    const classes = (s.class_enrollments ?? [])
                      .filter((e) => e.status === 'active')
                      .map((e) => (e.classes as unknown as { name: string } | null)?.name)
                      .filter(Boolean) as string[];
                    return (
                      <TableRow key={s.id}>
                        <TableCell>
                          <Link href={`/students/${s.id}`} className="font-medium hover:underline">
                            {s.full_name}
                          </Link>
                        </TableCell>
                        <TableCell className="text-muted-foreground text-sm">
                          {s.student_number ?? '—'}
                        </TableCell>
                        <TableCell className="text-sm">{s.grade_level ?? '—'}</TableCell>
                        <TableCell className="text-muted-foreground max-w-[220px] truncate text-sm">
                          {classes.join(', ') || 'Not enrolled'}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={s.status === 'active' ? 'success' : 'secondary'}
                            className="capitalize"
                          >
                            {s.status}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          {s.user_id ? (
                            <span className="text-success inline-flex items-center gap-1 text-xs">
                              <CheckCircle2 className="size-3.5" aria-hidden /> Linked
                            </span>
                          ) : (
                            <span className="text-muted-foreground text-xs">Not linked</span>
                          )}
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
      <Pagination
        page={page}
        total={count ?? 0}
        basePath="/students"
        params={{ q: q || undefined, status }}
      />
    </>
  );
}
