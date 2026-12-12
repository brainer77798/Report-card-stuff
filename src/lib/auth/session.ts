import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { User } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import type { Tables } from '@/types/database';
import { can, primaryRole, type Action, type AppRole, type SchoolRole } from '@/lib/permissions';

export const SCHOOL_COOKIE = 'gp_school';

export interface SchoolMembership {
  schoolId: string;
  name: string;
  kind: string;
  status: 'active' | 'archived';
  timezone: string;
  roles: SchoolRole[];
}

export interface AppContext {
  user: User;
  profile: Tables<'profiles'>;
  memberships: SchoolMembership[];
  school: SchoolMembership | null;
  roles: AppRole[];
  isPlatformAdmin: boolean;
  primary: AppRole | null;
}

/** Network-verified user (never trust cookies alone for authorization decisions). */
export const getAuthUser = cache(async (): Promise<User | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  return error ? null : data.user;
});

/**
 * Loads identity, profile and active-school roles for this request.
 * Returns null when there is no session OR the database refuses to show the profile — which is how
 * email-unverified or suspended accounts are locked out at the data layer (see private.is_active_user()).
 */
export const getAppContext = cache(async (): Promise<AppContext | null> => {
  const user = await getAuthUser();
  if (!user) return null;
  const supabase = await createClient();
  const { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();
  if (!profile) return null;

  const { data: rows } = await supabase
    .from('school_memberships')
    .select('role, status, schools(id, name, kind, status, timezone)')
    .eq('user_id', user.id)
    .eq('status', 'active');

  const bySchool = new Map<string, SchoolMembership>();
  for (const row of rows ?? []) {
    const s = row.schools;
    if (!s) continue;
    const existing = bySchool.get(s.id);
    if (existing) existing.roles.push(row.role);
    else
      bySchool.set(s.id, {
        schoolId: s.id,
        name: s.name,
        kind: s.kind,
        status: s.status,
        timezone: s.timezone,
        roles: [row.role],
      });
  }
  const memberships = [...bySchool.values()].sort(
    (a, b) =>
      Number(a.status === 'archived') - Number(b.status === 'archived') ||
      a.name.localeCompare(b.name),
  );

  const cookieSchool = (await cookies()).get(SCHOOL_COOKIE)?.value;
  const school =
    memberships.find((m) => m.schoolId === cookieSchool) ??
    memberships.find((m) => m.status === 'active') ??
    memberships[0] ??
    null;
  const roles: AppRole[] = [...(school?.roles ?? [])];
  if (profile.is_platform_admin) roles.push('platform_admin');

  return {
    user,
    profile,
    memberships,
    school,
    roles,
    isPlatformAdmin: profile.is_platform_admin,
    primary: primaryRole(roles),
  };
});

interface RequireOptions {
  /** Require at least one of these roles in the active school (or platform_admin). */
  allow?: readonly AppRole[];
  /** Require a school membership (default true). Platform pages pass false. */
  needSchool?: boolean;
  /** Pass the current path so login can send the user back. */
  next?: string;
}

/** Server-side gate for pages and actions. Redirects rather than throwing so the user always lands somewhere useful. */
export async function requireContext(opts: RequireOptions = {}): Promise<AppContext> {
  const ctx = await getAppContext();
  if (!ctx) {
    const user = await getAuthUser();
    if (user && !user.email_confirmed_at) redirect('/auth/unverified');
    if (user) redirect('/auth/unavailable');
    redirect('/login');
  }
  if (!ctx.profile.onboarding_completed_at && !ctx.isPlatformAdmin) redirect('/onboarding');
  const needSchool = opts.needSchool ?? true;
  if (needSchool && !ctx.school && !ctx.isPlatformAdmin) redirect('/onboarding');
  if (needSchool && !ctx.school) redirect('/schools');
  if (opts.allow && !ctx.roles.some((r) => opts.allow!.includes(r)))
    redirect('/dashboard?denied=1');
  return ctx;
}

/** Authorization check for server actions: throws a typed error that actions convert to a failed result. */
export class ForbiddenError extends Error {
  override name = 'ForbiddenError';
}
export function assertCan(ctx: AppContext, action: Action) {
  if (!can(ctx.roles, action)) throw new ForbiddenError('You do not have permission to do that.');
}
export function schoolIdOrThrow(ctx: AppContext): string {
  if (!ctx.school) throw new ForbiddenError('Select a school first.');
  return ctx.school.schoolId;
}
