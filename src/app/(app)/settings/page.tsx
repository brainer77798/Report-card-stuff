import Link from 'next/link';
import { requireContext } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { getPending } from '@/lib/auth/pending';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/feedback';
import {
  EmailChangeForms,
  NotificationPrefsForm,
  PasswordForm,
  ProfileForm,
} from '@/features/settings/components/settings-forms';

export const metadata = { title: 'Settings' };

const TABS = [
  { key: 'profile', label: 'Profile and appearance' },
  { key: 'notifications', label: 'Notifications' },
  { key: 'security', label: 'Password and email' },
  { key: 'privacy', label: 'Privacy and data' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

function supportedTimeZones(): string[] {
  try {
    const list = Intl.supportedValuesOf('timeZone');
    return list.includes('UTC') ? list : ['UTC', ...list];
  } catch {
    return ['UTC'];
  }
}

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const sp = await searchParams;
  // Settings are available to everyone signed in, including platform administrators without a school.
  const ctx = await requireContext({ needSchool: false });
  const supabase = await createClient();
  const tab: TabKey = TABS.some((t) => t.key === sp.tab) ? (sp.tab as TabKey) : 'profile';

  const [{ data: prefs }, pendingEmail, verifiedFor] = await Promise.all([
    supabase.from('notification_preferences').select('*').eq('user_id', ctx.user.id).maybeSingle(),
    getPending('email_change'),
    getPending('email_change_current'),
  ]);
  const p = ctx.profile;
  const timeZones = supportedTimeZones();

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Settings"
        description="Your profile, notifications, password and privacy."
      />

      <nav aria-label="Settings sections" className="flex gap-1 overflow-x-auto border-b">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/settings?tab=${t.key}`}
            aria-current={tab === t.key ? 'page' : undefined}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors',
              tab === t.key
                ? 'border-primary text-foreground'
                : 'text-muted-foreground hover:text-foreground border-transparent',
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {tab === 'profile' && (
        <Card>
          <CardHeader>
            <CardTitle>Profile and appearance</CardTitle>
            <CardDescription>
              Your name appears on your work and to classmates in your school.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ProfileForm
              defaults={{
                fullName: p.full_name,
                jobTitle: p.job_title ?? '',
                bio: p.bio ?? '',
                teachingSubjects: (p.teaching_subjects ?? []).join(', '),
                timezone: p.timezone,
                theme:
                  (['light', 'dark', 'system'] as const).find((t) => t === p.theme) ?? 'system',
              }}
              timeZones={timeZones}
            />
          </CardContent>
        </Card>
      )}

      {tab === 'notifications' && (
        <Card>
          <CardHeader>
            <CardTitle>Notifications</CardTitle>
            <CardDescription>Choose which updates also send you a reminder.</CardDescription>
          </CardHeader>
          <CardContent>
            <NotificationPrefsForm
              defaults={{
                assignments: prefs?.assignments ?? true,
                deadlines: prefs?.deadlines ?? true,
                grades: prefs?.grades ?? true,
                feedback: prefs?.feedback ?? true,
                attendance: prefs?.attendance ?? true,
                reminders: prefs?.reminders ?? true,
                announcements: prefs?.announcements ?? true,
              }}
            />
          </CardContent>
        </Card>
      )}

      {tab === 'security' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Password</CardTitle>
              <CardDescription>You must enter your current password to change it.</CardDescription>
            </CardHeader>
            <CardContent>
              <PasswordForm />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Email address</CardTitle>
              <CardDescription>
                Changing your email needs a code sent to your current address and one sent to the
                new address.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <EmailChangeForms
                currentEmail={p.email}
                pendingEmail={pendingEmail}
                currentVerified={Boolean(pendingEmail) && verifiedFor === pendingEmail}
              />
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'privacy' && (
        <Card>
          <CardHeader>
            <CardTitle>Your data</CardTitle>
            <CardDescription>
              Download a copy of the information this service holds about you.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <p className="text-muted-foreground text-sm">
              The download includes your profile, school memberships, notifications, planner
              entries, and the attendance, assignment and grade records you can see. It does not
              include other people&apos;s records.
            </p>
            <div>
              <Button asChild variant="outline">
                <a href="/api/account/export" download>
                  Download my data (JSON)
                </a>
              </Button>
            </div>
            <p className="text-muted-foreground text-sm">
              Account deletion is not available from this page yet. Ask your school administrator,
              or contact the service operator, to close your account.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
