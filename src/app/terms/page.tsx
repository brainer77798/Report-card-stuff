import type { Metadata } from 'next';
import Link from 'next/link';
import { Logo } from '@/components/layout/logo';

export const metadata: Metadata = { title: 'Terms of Service' };

export default function Page() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <Link href="/">
        <Logo />
      </Link>
      <h1 className="mt-8 text-3xl font-semibold tracking-tight">Terms of Service</h1>
      <p className="border-warning/40 bg-warning/10 mt-2 rounded-lg border p-3 text-sm">
        This is a starter template supplied with the open codebase. The operator of this deployment
        must replace it with terms reviewed by qualified legal counsel before onboarding real
        schools or students.
      </p>
      <div className="text-muted-foreground mt-6 space-y-4 text-sm leading-relaxed">
        <p>
          GradePilot stores educational records (grades, attendance, assignments) on behalf of
          schools and teachers. The school or teacher acts as the data controller; GradePilot acts
          as a processor.
        </p>
        <p>
          Students can only see their own published records. Staff access is limited to the classes
          and schools they belong to. Access to records is logged in an audit trail visible to
          school administrators.
        </p>
        <p>
          You can export your personal data from Settings → Privacy. Schools are responsible for
          lawful basis, parental consent where required, retention schedules and responding to
          data-subject requests.
        </p>
        <p>Questions: support@your-domain.example</p>
      </div>
    </div>
  );
}
