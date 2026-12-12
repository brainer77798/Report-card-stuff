import Link from 'next/link';
import { Logo } from '@/components/layout/logo';
import { ThemeToggle } from '@/components/layout/theme';

export default function OnboardingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-background min-h-dvh">
      <header className="mx-auto flex max-w-2xl items-center justify-between px-4 py-4">
        <Link href="/">
          <Logo />
        </Link>
        <ThemeToggle />
      </header>
      <main id="main" className="mx-auto max-w-2xl px-4 pb-16">
        {children}
      </main>
    </div>
  );
}
