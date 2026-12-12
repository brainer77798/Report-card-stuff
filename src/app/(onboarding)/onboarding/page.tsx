import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { OnboardingForms } from '@/features/onboarding/components/onboarding-forms';
import { getAppContext, getAuthUser } from '@/lib/auth/session';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export const metadata: Metadata = { title: 'Welcome' };

const COPY = {
  teacher: {
    title: 'Set up your classroom',
    body: 'Start your own workspace, or join your school with an invitation code.',
  },
  school_admin: {
    title: 'Set up your institution',
    body: 'Tell us about your school. You will be its administrator and can invite teachers and students next.',
  },
  student: {
    title: 'Join your school',
    body: 'Enter the invitation code from your teacher or school to see your grades, assignments and planner.',
  },
} as const;

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>;
}) {
  const { code } = await searchParams;
  const initialCode = typeof code === 'string' ? code.trim().slice(0, 200) : '';
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const ctx = await getAppContext();
  if (!ctx) redirect('/auth/unverified'); // not verified in the database ⇒ back to verification
  if (ctx.profile.onboarding_completed_at && ctx.school) redirect('/dashboard');
  const intent = ctx.profile.signup_intent as keyof typeof COPY;
  const copy = COPY[intent] ?? COPY.teacher;
  return (
    <Card>
      <CardHeader className="p-6 pb-2">
        <CardTitle className="text-xl">{copy.title}</CardTitle>
        <CardDescription>{copy.body}</CardDescription>
      </CardHeader>
      <CardContent className="p-6 pt-4">
        <OnboardingForms
          intent={intent in COPY ? intent : 'teacher'}
          fullName={ctx.profile.full_name}
          initialCode={initialCode}
        />
      </CardContent>
    </Card>
  );
}
