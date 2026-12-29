import Link from 'next/link';
import { GraduationCap } from 'lucide-react';
import { requireContext } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { formatDate, formatPercent } from '@/lib/utils';
import type { CategoryResult } from '@/lib/calculations/grading';
import { Badge } from '@/components/ui/badge';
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

export const metadata = { title: 'My grades' };

export default async function MyGradesPage() {
  // Everything here is what the database has published to this student. RLS hides drafts and unpublished results.
  const ctx = await requireContext({ allow: ['student'] });
  const supabase = await createClient();

  const [{ data: termGrades }, { data: terms }, { data: results }, { data: comments }] =
    await Promise.all([
      supabase
        .from('term_grades')
        .select(
          'publication_id, term_id, percentage, letter, breakdown, created_at, class_subjects(subjects(name), classes(name))',
        )
        .order('created_at', { ascending: false }),
      supabase.from('academic_terms').select('id, name').eq('school_id', ctx.school!.schoolId),
      supabase
        .from('assessment_results')
        .select(
          'id, score, status, is_late, assignments(title, max_points, class_subjects(subjects(name)))',
        )
        .eq('is_published', true)
        .order('graded_at', { ascending: false, nullsFirst: false }),
      supabase
        .from('grade_comments')
        .select('result_id, body, created_at')
        .eq('visible_to_student', true)
        .order('created_at'),
    ]);

  const termNames = new Map((terms ?? []).map((t) => [t.id, t.name]));

  const commentsByResult = new Map<string, { body: string; created_at: string }[]>();
  for (const c of comments ?? []) {
    const list = commentsByResult.get(c.result_id) ?? [];
    list.push({ body: c.body, created_at: c.created_at });
    commentsByResult.set(c.result_id, list);
  }

  // Keep only the newest publication for each subject and term so older versions do not repeat.
  const seen = new Set<string>();
  const currentTermGrades = (termGrades ?? []).filter((t) => {
    const cs = t.class_subjects as unknown as {
      subjects: { name: string } | null;
      classes: { name: string } | null;
    } | null;
    const termName = t.term_id ? (termNames.get(t.term_id) ?? null) : null;
    const key = `${cs?.subjects?.name}|${cs?.classes?.name}|${termName}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const hasAnything = currentTermGrades.length > 0 || (results ?? []).length > 0;

  return (
    <div className="grid gap-6">
      <PageHeader
        title="My grades"
        description={`Results published to ${ctx.profile.full_name ?? 'you'} by your teachers. Corrections appear here with the new grade.`}
      />

      {!hasAnything ? (
        <EmptyState
          icon={<GraduationCap className="size-5" />}
          title="No grades published yet"
          description="When your teachers publish grades they appear here, with any feedback."
          action={
            <Link href="/assignments" className="text-sm font-medium underline">
              View assignments
            </Link>
          }
        />
      ) : null}

      {currentTermGrades.length > 0 && (
        <section aria-labelledby="term-heading" className="grid gap-3">
          <h2 id="term-heading" className="text-base font-semibold">
            Term grades
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            {currentTermGrades.map((t) => {
              const cs = t.class_subjects as unknown as {
                subjects: { name: string } | null;
                classes: { name: string } | null;
              } | null;
              const termName = t.term_id ? (termNames.get(t.term_id) ?? 'Term') : 'Term';
              const breakdown = (t.breakdown as unknown as CategoryResult[] | null) ?? [];
              return (
                <Card key={`${t.publication_id}-${cs?.subjects?.name}`}>
                  <CardHeader>
                    <CardTitle className="text-base">{cs?.subjects?.name ?? 'Subject'}</CardTitle>
                    <CardDescription>
                      {cs?.classes?.name ?? 'Class'} · {termName} · published{' '}
                      {formatDate(t.created_at, { dateStyle: 'medium' })}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="grid gap-3">
                    <p className="text-3xl font-semibold tabular-nums">
                      {t.percentage === null ? 'No grade yet' : formatPercent(Number(t.percentage))}
                      {t.letter && (
                        <span className="text-muted-foreground ml-2 text-lg font-medium">
                          {t.letter}
                        </span>
                      )}
                    </p>
                    {breakdown.length > 0 && (
                      <details className="text-sm">
                        <summary className="cursor-pointer font-medium">
                          How this was calculated
                        </summary>
                        <ul className="mt-2 grid gap-1">
                          {breakdown.map((b) => (
                            <li key={b.categoryId} className="flex justify-between gap-3">
                              <span>
                                {b.name} ({b.weight}%)
                              </span>
                              <span className="tabular-nums">
                                {b.percent === null ? 'No graded work' : formatPercent(b.percent)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </section>
      )}

      {(results ?? []).length > 0 && (
        <section aria-labelledby="results-heading" className="grid gap-3">
          <h2 id="results-heading" className="text-base font-semibold">
            Assignment results
          </h2>
          <div className="overflow-x-auto rounded-xl border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Assignment</TableHead>
                  <TableHead>Subject</TableHead>
                  <TableHead>Score</TableHead>
                  <TableHead>Feedback</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(results ?? []).map((r) => {
                  const a = r.assignments as unknown as {
                    title: string;
                    max_points: number;
                    class_subjects: { subjects: { name: string } | null } | null;
                  } | null;
                  const feedback = commentsByResult.get(r.id) ?? [];
                  return (
                    <TableRow key={r.id}>
                      <TableCell className="font-medium">{a?.title ?? 'Assignment'}</TableCell>
                      <TableCell>{a?.class_subjects?.subjects?.name ?? '—'}</TableCell>
                      <TableCell className="tabular-nums">
                        {r.status === 'graded' && r.score !== null ? (
                          `${Number(r.score)} / ${Number(a?.max_points ?? 0)}`
                        ) : (
                          <Badge variant="secondary" className="capitalize">
                            {r.status}
                          </Badge>
                        )}
                        {r.is_late && (
                          <Badge variant="warning" className="ml-2">
                            Late
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-muted-foreground max-w-[360px] text-sm whitespace-normal">
                        {feedback.length === 0
                          ? '—'
                          : feedback.map((f, i) => <p key={i}>{f.body}</p>)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </section>
      )}
    </div>
  );
}
