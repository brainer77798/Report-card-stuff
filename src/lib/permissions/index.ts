/**
 * Pure authorization matrix used for UI gating and server-action pre-checks.
 * It is a convenience layer: the database (RLS + column grants) is the source of truth and rejects anything
 * this matrix would wrongly allow.
 */
export type SchoolRole = 'school_admin' | 'teacher' | 'student';
export type AppRole = SchoolRole | 'platform_admin';

export type Action =
  | 'platform.manage'
  | 'school.manage'
  | 'members.manage'
  | 'academics.manage' // years, terms, subjects, classes, class-subject assignment
  | 'students.manage'
  | 'students.view'
  | 'enrollment.manage'
  | 'gradebook.edit'
  | 'gradebook.publish'
  | 'assignments.manage'
  | 'attendance.record'
  | 'planner.class_events'
  | 'planner.school_events'
  | 'analytics.view'
  | 'reports.staff'
  | 'reports.own'
  | 'announcements.class'
  | 'announcements.school'
  | 'audit.view';

const MATRIX: Record<Action, readonly AppRole[]> = {
  'platform.manage': ['platform_admin'],
  'school.manage': ['school_admin'],
  'members.manage': ['school_admin'],
  'academics.manage': ['school_admin'],
  'students.manage': ['school_admin', 'teacher'],
  'students.view': ['school_admin', 'teacher'],
  'enrollment.manage': ['school_admin', 'teacher'],
  'gradebook.edit': ['school_admin', 'teacher'],
  'gradebook.publish': ['school_admin', 'teacher'],
  'assignments.manage': ['school_admin', 'teacher'],
  'attendance.record': ['school_admin', 'teacher'],
  'planner.class_events': ['school_admin', 'teacher'],
  'planner.school_events': ['school_admin'],
  'analytics.view': ['school_admin', 'teacher', 'student'],
  'reports.staff': ['school_admin', 'teacher'],
  'reports.own': ['student'],
  'announcements.class': ['school_admin', 'teacher'],
  'announcements.school': ['school_admin'],
  'audit.view': ['school_admin', 'platform_admin'],
};

export function can(roles: Iterable<AppRole>, action: Action): boolean {
  const allowed = MATRIX[action];
  for (const r of roles) if (allowed.includes(r)) return true;
  return false;
}

export function isStaff(roles: Iterable<AppRole>) {
  return can(roles, 'students.view');
}

/** Which dashboard a user lands on. Teachers who also administer a school get the teaching view by default. */
export function primaryRole(roles: Iterable<AppRole>): AppRole | null {
  const set = new Set(roles);
  if (set.has('teacher')) return 'teacher';
  if (set.has('school_admin')) return 'school_admin';
  if (set.has('student')) return 'student';
  if (set.has('platform_admin')) return 'platform_admin';
  return null;
}

export type NavIcon =
  | 'dashboard'
  | 'students'
  | 'teachers'
  | 'schools'
  | 'classes'
  | 'subjects'
  | 'gradebook'
  | 'assignments'
  | 'grades'
  | 'planner'
  | 'attendance'
  | 'analytics'
  | 'reports'
  | 'notifications'
  | 'settings'
  | 'audit';

export interface NavItem {
  href: string;
  label: string;
  icon: NavIcon;
  /** Visible if the user holds ANY of these roles. */
  roles: readonly AppRole[];
}

export const NAV_ITEMS: readonly NavItem[] = [
  {
    href: '/dashboard',
    label: 'Dashboard',
    icon: 'dashboard',
    roles: ['platform_admin', 'school_admin', 'teacher', 'student'],
  },
  {
    href: '/schools',
    label: 'Schools',
    icon: 'schools',
    roles: ['platform_admin', 'school_admin'],
  },
  { href: '/teachers', label: 'Teachers', icon: 'teachers', roles: ['school_admin'] },
  { href: '/students', label: 'Students', icon: 'students', roles: ['school_admin', 'teacher'] },
  { href: '/classes', label: 'Classes', icon: 'classes', roles: ['school_admin', 'teacher'] },
  { href: '/subjects', label: 'Subjects', icon: 'subjects', roles: ['school_admin', 'teacher'] },
  { href: '/gradebook', label: 'Gradebook', icon: 'gradebook', roles: ['school_admin', 'teacher'] },
  {
    href: '/assignments',
    label: 'Assignments',
    icon: 'assignments',
    roles: ['school_admin', 'teacher', 'student'],
  },
  { href: '/grades', label: 'My grades', icon: 'grades', roles: ['student'] },
  {
    href: '/attendance',
    label: 'Attendance',
    icon: 'attendance',
    roles: ['school_admin', 'teacher', 'student'],
  },
  {
    href: '/planner',
    label: 'Planner',
    icon: 'planner',
    roles: ['school_admin', 'teacher', 'student'],
  },
  {
    href: '/analytics',
    label: 'Analytics',
    icon: 'analytics',
    roles: ['school_admin', 'teacher', 'student'],
  },
  {
    href: '/reports',
    label: 'Reports',
    icon: 'reports',
    roles: ['school_admin', 'teacher', 'student'],
  },
  {
    href: '/notifications',
    label: 'Notifications',
    icon: 'notifications',
    roles: ['platform_admin', 'school_admin', 'teacher', 'student'],
  },
  { href: '/audit', label: 'Audit log', icon: 'audit', roles: ['platform_admin', 'school_admin'] },
  {
    href: '/settings',
    label: 'Settings',
    icon: 'settings',
    roles: ['platform_admin', 'school_admin', 'teacher', 'student'],
  },
];

export function navFor(roles: Iterable<AppRole>): NavItem[] {
  const set = new Set(roles);
  return NAV_ITEMS.filter((i) => i.roles.some((r) => set.has(r)));
}
