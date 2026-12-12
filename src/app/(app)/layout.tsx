import { AppShell } from '@/components/layout/app-shell';
import { requireContext } from '@/lib/auth/session';
import { navFor } from '@/lib/permissions';

const ROLE_LABEL: Record<string, string> = {
  platform_admin: 'Platform administrator',
  school_admin: 'School administrator',
  teacher: 'Teacher',
  student: 'Student',
};

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireContext({ needSchool: false });
  const { createClient } = await import('@/lib/supabase/server');
  const supabase = await createClient();
  const { count } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', ctx.user.id)
    .eq('is_read', false);
  const nav = navFor(ctx.roles).map(({ href, label, icon }) => ({ href, label, icon }));
  return (
    <AppShell
      nav={nav}
      user={{ name: ctx.profile.full_name, email: ctx.profile.email }}
      schools={ctx.memberships.map((m) => ({ id: m.schoolId, name: m.name }))}
      activeSchoolId={ctx.school?.schoolId ?? null}
      unread={count ?? 0}
      roleLabel={ctx.primary ? ROLE_LABEL[ctx.primary]! : 'Member'}
    >
      {children}
    </AppShell>
  );
}
