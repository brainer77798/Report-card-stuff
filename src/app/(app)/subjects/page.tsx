import { BookText } from 'lucide-react';
import { requireContext } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState, PageHeader } from '@/components/ui/feedback';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  SubjectDialog,
  SubjectStatusButton,
  StatusBadge,
} from '@/features/curriculum/components/curriculum-forms';

export const metadata = { title: 'Subjects' };

export default async function SubjectsPage() {
  const ctx = await requireContext({ allow: ['school_admin', 'teacher'] });
  const supabase = await createClient();
  const isAdmin = ctx.roles.includes('school_admin');
  const { data: subjects } = await supabase
    .from('subjects')
    .select('id, name, code, description, color, status, category_template')
    .eq('school_id', ctx.school!.schoolId)
    .order('name');
  const list = subjects ?? [];

  return (
    <>
      <PageHeader
        title="Subjects"
        description={
          isAdmin
            ? 'The subjects your school teaches. Assign them to classes from each class page.'
            : 'The subjects your school teaches.'
        }
        actions={isAdmin ? <SubjectDialog /> : null}
      />
      <Card>
        <CardContent className="p-0">
          {list.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<BookText />}
                title="No subjects yet"
                description={
                  isAdmin
                    ? 'Add the subjects your school teaches, such as Mathematics or Biology.'
                    : 'Your administrator has not added subjects yet.'
                }
                action={isAdmin ? <SubjectDialog /> : undefined}
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Subject</TableHead>
                    <TableHead>Code</TableHead>
                    <TableHead>Default categories</TableHead>
                    <TableHead>Status</TableHead>
                    {isAdmin && (
                      <TableHead className="text-right">
                        <span className="sr-only">Actions</span>
                      </TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.map((s) => {
                    const categories = Array.isArray(s.category_template)
                      ? (s.category_template as { name: string; weight: number }[])
                      : [];
                    return (
                      <TableRow key={s.id}>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <span
                              className="size-2.5 shrink-0 rounded-full"
                              style={{ background: s.color }}
                              aria-hidden
                            />
                            <div className="min-w-0">
                              <p className="font-medium">{s.name}</p>
                              {s.description && (
                                <p className="text-muted-foreground max-w-md truncate text-xs">
                                  {s.description}
                                </p>
                              )}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="text-muted-foreground text-sm">
                          {s.code ?? '—'}
                        </TableCell>
                        <TableCell className="text-muted-foreground text-sm">
                          {categories.length
                            ? categories.map((c) => `${c.name} ${c.weight}%`).join(' · ')
                            : 'Standard'}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={s.status} />
                        </TableCell>
                        {isAdmin && (
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1">
                              <SubjectDialog
                                subjectId={s.id}
                                defaults={{
                                  name: s.name,
                                  code: s.code ?? '',
                                  description: s.description ?? '',
                                  color: s.color,
                                  categoryTemplate: categories
                                    .map((c) => `${c.name}: ${c.weight}`)
                                    .join('\n'),
                                }}
                              />
                              <SubjectStatusButton subjectId={s.id} status={s.status} />
                            </div>
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </>
  );
}
