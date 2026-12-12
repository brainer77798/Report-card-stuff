import type { Metadata } from 'next';
import { LoginForm } from '@/features/auth/components/login-form';
import { safeNext } from '@/lib/auth/safe-redirect';

export const metadata: Metadata = { title: 'Sign in' };
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; reset?: string; error?: string }>;
}) {
  const sp = await searchParams;
  return (
    <LoginForm next={sp.next ? safeNext(sp.next) : undefined} notice={sp.reset} error={sp.error} />
  );
}
