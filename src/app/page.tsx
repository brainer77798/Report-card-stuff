import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  BarChart3,
  CalendarDays,
  ClipboardCheck,
  FileDown,
  GraduationCap,
  LockKeyhole,
  Scale,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Logo } from '@/components/layout/logo';
import { ThemeToggle } from '@/components/layout/theme';
import { hasPublicEnv } from '@/lib/env';
import { getAuthUser } from '@/lib/auth/session';

const FEATURES = [
  {
    icon: Scale,
    title: 'Weighted gradebook',
    body: 'Homework 20%, quizzes 20%, tests 30%, exams 30% — or your own. Excused, missing and late work handled correctly, with full change history.',
  },
  {
    icon: ClipboardCheck,
    title: 'Attendance',
    body: 'Record present, absent, late and excused in seconds and see accurate rates per student and class.',
  },
  {
    icon: CalendarDays,
    title: 'Academic planner',
    body: 'Deadlines, exams, study sessions and school events on a monthly, weekly and daily calendar, timezone-aware.',
  },
  {
    icon: BarChart3,
    title: 'Analytics',
    body: 'Grade distributions, subject and class comparisons, attendance trends and individual progress — straight from your data.',
  },
  {
    icon: FileDown,
    title: 'Reports & exports',
    body: 'Report cards, class and attendance reports as PDF, CSV or Excel, generated server-side within your permissions.',
  },
  {
    icon: LockKeyhole,
    title: 'Private by design',
    body: 'Multi-school isolation enforced in the database. Students see only their own published records.',
  },
];

export default async function Home() {
  if (hasPublicEnv() && (await getAuthUser())) redirect('/dashboard');
  return (
    <div className="bg-background min-h-dvh">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
        <Logo />
        <nav className="flex items-center gap-2" aria-label="Primary">
          <ThemeToggle />
          <Button asChild variant="ghost">
            <Link href="/login">Sign in</Link>
          </Button>
          <Button asChild>
            <Link href="/signup">Get started</Link>
          </Button>
        </nav>
      </header>
      <main id="main">
        <section className="relative overflow-hidden">
          <div
            aria-hidden
            className="bg-primary/20 pointer-events-none absolute inset-x-0 -top-24 mx-auto h-72 max-w-3xl rounded-full blur-3xl"
          />
          <div className="relative mx-auto max-w-4xl px-4 py-20 text-center sm:px-6 sm:py-28">
            <span className="bg-card text-muted-foreground mb-5 inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium">
              <GraduationCap className="text-primary size-4" /> Built for teachers, students and
              schools
            </span>
            <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-6xl">
              The calm, accurate way to run grades, attendance and planning.
            </h1>
            <p className="text-muted-foreground mx-auto mt-5 max-w-2xl text-lg text-pretty">
              GradePilot brings your gradebook, assignments, attendance, calendar and reports into
              one secure workspace — for a single classroom or an entire institution.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Button asChild size="lg">
                <Link href="/signup">Create your account</Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link href="/login">Sign in</Link>
              </Button>
            </div>
          </div>
        </section>
        <section className="mx-auto max-w-6xl px-4 pb-24 sm:px-6" aria-labelledby="features">
          <h2 id="features" className="sr-only">
            Features
          </h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, body }) => (
              <li
                key={title}
                className="bg-card rounded-2xl border p-6 shadow-[0_1px_2px_rgb(13_19_48/0.04)]"
              >
                <span className="bg-accent text-accent-foreground mb-4 flex size-10 items-center justify-center rounded-xl">
                  <Icon className="size-5" />
                </span>
                <h3 className="font-semibold">{title}</h3>
                <p className="text-muted-foreground mt-1.5 text-sm">{body}</p>
              </li>
            ))}
          </ul>
        </section>
      </main>
      <footer className="text-muted-foreground border-t py-6 text-center text-xs">
        <Link href="/terms" className="hover:underline">
          Terms
        </Link>{' '}
        ·{' '}
        <Link href="/privacy" className="hover:underline">
          Privacy
        </Link>{' '}
        · © {new Date().getFullYear()} GradePilot
      </footer>
    </div>
  );
}
