import Link from 'next/link';
import { BookOpenCheck, CalendarCheck2, ShieldCheck } from 'lucide-react';
import { Logo } from '@/components/layout/logo';
import { ThemeToggle } from '@/components/layout/theme';

const POINTS = [
  {
    icon: BookOpenCheck,
    title: 'A gradebook that does the maths',
    body: 'Weighted categories, scales and publishing history in one place.',
  },
  {
    icon: CalendarCheck2,
    title: 'Plan the whole term',
    body: 'Deadlines, exams, attendance and study sessions on one calendar.',
  },
  {
    icon: ShieldCheck,
    title: 'Private by design',
    body: 'Every school is isolated and students only ever see their own records.',
  },
];

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <aside className="relative hidden overflow-hidden bg-[#0d1330] p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-32 -right-24 size-[28rem] rounded-full bg-indigo-500/25 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-40 -left-24 size-[26rem] rounded-full bg-sky-500/15 blur-3xl"
        />
        <Link href="/" className="relative w-fit">
          <Logo inverted />
        </Link>
        <div className="relative grid max-w-md gap-8">
          <h2 className="text-4xl leading-tight font-semibold tracking-tight">
            Every grade, every deadline, every student — in one calm place.
          </h2>
          <ul className="grid gap-5">
            {POINTS.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex gap-4">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15">
                  <Icon className="size-5 text-indigo-200" />
                </span>
                <span className="grid gap-0.5">
                  <span className="font-medium">{title}</span>
                  <span className="text-sm text-indigo-100/70">{body}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-indigo-100/50">
          © {new Date().getFullYear()} GradePilot
        </p>
      </aside>
      <main className="bg-background flex min-h-dvh flex-col">
        <div className="flex items-center justify-between p-4 sm:p-6">
          <Link href="/" className="lg:invisible">
            <Logo />
          </Link>
          <ThemeToggle />
        </div>
        <div className="mx-auto flex w-full max-w-[26rem] flex-1 flex-col justify-center px-4 pb-12 sm:px-0">
          {children}
        </div>
      </main>
    </div>
  );
}
