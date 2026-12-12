'use client';
import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  BarChart3,
  Bell,
  BookOpenCheck,
  BookText,
  Building2,
  CalendarDays,
  ClipboardCheck,
  FileText,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  Presentation,
  School,
  Settings,
  ShieldCheck,
  Users,
  UserSquare2,
  X,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Avatar } from '@/components/ui/misc';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Select } from '@/components/ui/input';
import { Logo } from '@/components/layout/logo';
import { ThemeToggle } from '@/components/layout/theme';
import { cn } from '@/lib/utils';
import type { NavIcon } from '@/lib/permissions';
import { signOutAction } from '@/features/auth/actions';
import { switchSchoolAction } from '@/features/shell/actions';

const ICONS: Record<NavIcon, LucideIcon> = {
  dashboard: LayoutDashboard,
  students: Users,
  teachers: UserSquare2,
  schools: Building2,
  classes: School,
  subjects: BookText,
  gradebook: BookOpenCheck,
  assignments: FileText,
  grades: GraduationCap,
  planner: CalendarDays,
  attendance: ClipboardCheck,
  analytics: BarChart3,
  reports: Presentation,
  notifications: Bell,
  settings: Settings,
  audit: ShieldCheck,
};

export interface ShellProps {
  nav: { href: string; label: string; icon: NavIcon }[];
  user: { name: string; email: string; avatarUrl?: string | null };
  schools: { id: string; name: string }[];
  activeSchoolId: string | null;
  unread: number;
  roleLabel: string;
  children: React.ReactNode;
}

function NavLinks({
  nav,
  unread,
  onNavigate,
}: Pick<ShellProps, 'nav' | 'unread'> & { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="grid gap-0.5">
      {nav.map((item) => {
        const Icon = ICONS[item.icon];
        const active =
          pathname === item.href ||
          (item.href !== '/dashboard' && pathname.startsWith(item.href + '/'));
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'group text-sidebar-foreground/85 hover:bg-sidebar-accent focus-visible:ring-ring flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors outline-none hover:text-white focus-visible:ring-2',
              active && 'bg-sidebar-accent text-white shadow-[inset_2px_0_0_0_#818cf8]',
            )}
          >
            <Icon className="size-[18px] shrink-0 opacity-80 group-hover:opacity-100" />
            <span className="flex-1 truncate">{item.label}</span>
            {item.icon === 'notifications' && unread > 0 && (
              <span
                className="rounded-full bg-indigo-500 px-1.5 py-0.5 text-[10px] leading-none font-semibold text-white"
                aria-label={`${unread} unread`}
              >
                {unread > 99 ? '99+' : unread}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

export function AppShell({
  nav,
  user,
  schools,
  activeSchoolId,
  unread,
  roleLabel,
  children,
}: ShellProps) {
  const [open, setOpen] = React.useState(false);
  const router = useRouter();
  const pathname = usePathname();
  // Close the mobile menu when the route changes. Adjusting state during render avoids an extra effect pass.
  const [shownPath, setShownPath] = React.useState(pathname);
  if (shownPath !== pathname) {
    setShownPath(pathname);
    setOpen(false);
  }

  async function onSwitch(id: string) {
    const res = await switchSchoolAction(id);
    if (!res.ok) toast.error(res.error);
    else router.refresh();
  }

  const sidebar = (
    <div className="bg-sidebar text-sidebar-foreground flex h-full flex-col gap-5 p-4">
      <Link href="/dashboard" className="px-2 pt-1">
        <Logo inverted />
      </Link>
      {schools.length > 0 && (
        <div className="px-1">
          <label
            htmlFor="school-switch"
            className="text-sidebar-foreground/60 mb-1 block px-1 text-[11px] font-medium tracking-wide uppercase"
          >
            School
          </label>
          {schools.length > 1 ? (
            <Select
              id="school-switch"
              value={activeSchoolId ?? ''}
              onChange={(e) => void onSwitch(e.target.value)}
              className="border-sidebar-border bg-sidebar-accent h-9 text-white"
            >
              {schools.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          ) : (
            <p className="border-sidebar-border bg-sidebar-accent truncate rounded-lg border px-3 py-2 text-sm font-medium text-white">
              {schools[0]!.name}
            </p>
          )}
        </div>
      )}
      <div className="-mx-1 flex-1 overflow-y-auto px-1">
        <NavLinks nav={nav} unread={unread} onNavigate={() => setOpen(false)} />
      </div>
      <p className="text-sidebar-foreground/50 px-3 text-[11px]">Signed in as {roleLabel}</p>
    </div>
  );

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[16.5rem_minmax(0,1fr)]">
      <aside className="border-sidebar-border sticky top-0 hidden h-dvh border-r lg:block">
        {sidebar}
      </aside>

      {open && (
        <div
          className="fixed inset-0 z-40 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation"
        >
          <button
            aria-label="Close menu"
            className="absolute inset-0 bg-[#050816]/60"
            onClick={() => setOpen(false)}
          />
          <div className="animate-in slide-in-from-left absolute inset-y-0 left-0 w-72 max-w-[85vw] duration-200">
            {sidebar}
            <Button
              variant="ghost"
              size="icon"
              className="absolute top-3 right-3 text-white hover:bg-white/10 hover:text-white"
              onClick={() => setOpen(false)}
              aria-label="Close menu"
            >
              <X />
            </Button>
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-col">
        <header className="bg-background/85 sticky top-0 z-30 flex h-14 items-center gap-2 border-b px-3 backdrop-blur sm:px-6">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            onClick={() => setOpen(true)}
            aria-label="Open menu"
            aria-expanded={open}
          >
            <Menu />
          </Button>
          <div className="flex-1" />
          <Button
            asChild
            variant="ghost"
            size="icon"
            className="relative"
            aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
          >
            <Link href="/notifications">
              <Bell />
              {unread > 0 && (
                <span
                  className="bg-primary ring-background absolute top-1.5 right-1.5 size-2 rounded-full ring-2"
                  aria-hidden
                />
              )}
            </Link>
          </Button>
          <ThemeToggle />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className="focus-visible:ring-ring flex items-center gap-2 rounded-full p-0.5 outline-none focus-visible:ring-2"
                aria-label="Account menu"
              >
                <Avatar name={user.name} src={user.avatarUrl} size={32} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuLabel className="grid gap-0.5 py-2">
                <span className="text-foreground truncate text-sm font-semibold">
                  {user.name || 'Your account'}
                </span>
                <span className="truncate font-normal">{user.email}</span>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link href="/settings">
                  <Settings /> Settings
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <form action={signOutAction} className="w-full">
                  <button type="submit" className="flex w-full items-center gap-2">
                    <LogOut /> Sign out
                  </button>
                </form>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>
        <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
