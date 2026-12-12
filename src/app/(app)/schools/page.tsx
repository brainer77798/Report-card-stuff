import { requireContext } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState, PageHeader } from '@/components/ui/feedback';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDate } from '@/lib/utils';
import {
  AcademicTermForm,
  AcademicYearForm,
  PlatformCreateSchoolForm,
  PlatformSchoolRowActions,
  SchoolSettingsForm,
  TermRowActions,
  YearRowActions,
} from '@/features/school/components/school-forms';

export const metadata = { title: 'Schools' };

export default async function SchoolsPage() {
  const ctx = await requireContext({
    needSchool: false,
    allow: ['platform_admin', 'school_admin'],
  });
  const supabase = await createClient();
  const showPlatform = ctx.isPlatformAdmin;
  const showSchool = !!ctx.school && ctx.school.roles.includes('school_admin');

  const [platformSchools, school, years, terms] = await Promise.all([
    showPlatform
      ? supabase
          .from('schools')
          .select('id, name, kind, status, timezone, created_at')
          .order('name')
      : Promise.resolve({ data: [] }),
    showSchool
      ? supabase
          .from('schools')
          .select('name, timezone, contact_email, contact_phone, address, country')
          .eq('id', ctx.school!.schoolId)
          .single()
      : Promise.resolve({ data: null }),
    showSchool
      ? supabase
          .from('academic_years')
          .select('id, name, starts_on, ends_on, is_current, status')
          .eq('school_id', ctx.school!.schoolId)
          .order('starts_on', { ascending: false })
      : Promise.resolve({ data: [] }),
    showSchool
      ? supabase
          .from('academic_terms')
          .select('id, name, starts_on, ends_on, is_current, academic_year_id')
          .eq('school_id', ctx.school!.schoolId)
          .order('starts_on')
      : Promise.resolve({ data: [] }),
  ]);

  const yearList = years.data ?? [];
  const termList = terms.data ?? [];
  const activeYears = yearList.filter((y) => y.status === 'active');

  return (
    <>
      <PageHeader
        title="Schools"
        description={
          showPlatform
            ? 'Create schools, assign administrators and manage platform-level status.'
            : 'School details, academic years and terms.'
        }
      />

      {showPlatform && (
        <section className="grid gap-6" aria-labelledby="platform-heading">
          <div className="grid gap-6 xl:grid-cols-[1fr_1.4fr]">
            <Card>
              <CardHeader>
                <CardTitle id="platform-heading" className="text-base">
                  Create a school
                </CardTitle>
                <CardDescription>
                  Creates the school with its default grading scale and assigns the administrator
                  you name. You are removed from the school afterwards so you keep no academic
                  access.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <PlatformCreateSchoolForm />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">All schools</CardTitle>
                <CardDescription>
                  Platform view. Records inside each school stay private to its staff.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {(platformSchools.data ?? []).length === 0 ? (
                  <EmptyState
                    title="No schools yet"
                    description="Create the first school using the form."
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>School</TableHead>
                          <TableHead>Created</TableHead>
                          <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(platformSchools.data ?? []).map((s) => (
                          <TableRow key={s.id}>
                            <TableCell>
                              <p className="font-medium">{s.name}</p>
                              <p className="text-muted-foreground text-xs">{s.timezone}</p>
                            </TableCell>
                            <TableCell className="text-muted-foreground text-sm whitespace-nowrap">
                              {formatDate(s.created_at)}
                            </TableCell>
                            <TableCell>
                              <PlatformSchoolRowActions schoolId={s.id} status={s.status} />
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </section>
      )}

      {showSchool && school.data && (
        <section className="mt-8 grid gap-6" aria-labelledby="school-heading">
          <h2 id="school-heading" className="sr-only">
            School settings
          </h2>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">School details</CardTitle>
              <CardDescription>
                Used on reports and for every date and deadline in the school.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <SchoolSettingsForm
                defaults={{
                  name: school.data.name,
                  timezone: school.data.timezone,
                  contactEmail: school.data.contact_email ?? '',
                  contactPhone: school.data.contact_phone ?? '',
                  address: school.data.address ?? '',
                  country: school.data.country ?? '',
                }}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Academic years</CardTitle>
              <CardDescription>
                The current year is used as the default for new classes and reports.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-6">
              <AcademicYearForm />
              {yearList.length === 0 ? (
                <EmptyState
                  title="No academic years yet"
                  description="Add a year above, then add its terms."
                />
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Year</TableHead>
                        <TableHead>Dates</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {yearList.map((y) => (
                        <TableRow key={y.id}>
                          <TableCell className="font-medium">{y.name}</TableCell>
                          <TableCell className="text-muted-foreground text-sm whitespace-nowrap">
                            {formatDate(y.starts_on)} – {formatDate(y.ends_on)}
                          </TableCell>
                          <TableCell>
                            <div className="flex gap-1.5">
                              {y.is_current && <Badge variant="success">Current</Badge>}
                              {y.status === 'archived' && (
                                <Badge variant="secondary">Archived</Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <YearRowActions
                              yearId={y.id}
                              isCurrent={y.is_current}
                              archived={y.status === 'archived'}
                            />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Terms</CardTitle>
              <CardDescription>
                Terms group assignments and let you publish term grades.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-6">
              {activeYears.length > 0 ? (
                <AcademicTermForm years={activeYears.map((y) => ({ id: y.id, name: y.name }))} />
              ) : (
                <p className="text-muted-foreground text-sm">
                  Add an academic year before adding terms.
                </p>
              )}
              {termList.length === 0 ? (
                <EmptyState title="No terms yet" description="Terms appear here once added." />
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Term</TableHead>
                        <TableHead>Year</TableHead>
                        <TableHead>Dates</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {termList.map((t) => (
                        <TableRow key={t.id}>
                          <TableCell className="font-medium">{t.name}</TableCell>
                          <TableCell className="text-muted-foreground text-sm">
                            {yearList.find((y) => y.id === t.academic_year_id)?.name ?? '—'}
                          </TableCell>
                          <TableCell className="text-muted-foreground text-sm whitespace-nowrap">
                            {formatDate(t.starts_on)} – {formatDate(t.ends_on)}
                          </TableCell>
                          <TableCell>
                            {t.is_current && <Badge variant="success">Current</Badge>}
                          </TableCell>
                          <TableCell>
                            <TermRowActions termId={t.id} isCurrent={t.is_current} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </section>
      )}
    </>
  );
}
