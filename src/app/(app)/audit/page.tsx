import { notFound } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { requireContext } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { can } from '@/lib/permissions';
import { formatDateTime } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { EmptyState, PageHeader } from '@/components/ui/feedback';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export const metadata = { title: 'Audit log' };

const LIMIT = 200;

export default async function AuditPage() {
  const ctx = await requireContext({ needSchool: false });
  if (!can(ctx.roles, 'audit.view')) notFound();
  const supabase = await createClient();
  const schoolId = ctx.school?.schoolId ?? null;

  // The audit_logs policy limits rows to the school (or to platform administrators). Read-only for everyone.
  const query = supabase
    .from('audit_logs')
    .select('id, school_id, actor_id, action, entity_type, entity_id, metadata, created_at')
    .order('created_at', { ascending: false })
    .limit(LIMIT);
  const { data: rows } = await (schoolId ? query.eq('school_id', schoolId) : query);

  const actorIds = [
    ...new Set((rows ?? []).map((r) => r.actor_id).filter((v): v is string => !!v)),
  ];
  const { data: actors } = actorIds.length
    ? await supabase.from('profiles').select('id, full_name, email').in('id', actorIds)
    : { data: [] as { id: string; full_name: string; email: string }[] };
  const actorName = new Map((actors ?? []).map((a) => [a.id, a.full_name || a.email]));
  const timeZone = ctx.profile.timezone ?? 'UTC';

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Audit log"
        description={`The most recent ${LIMIT} recorded actions. Entries cannot be edited or deleted from the app.`}
      />
      {(rows ?? []).length === 0 ? (
        <EmptyState
          icon={<ShieldCheck className="size-5" />}
          title="No activity recorded yet"
          description="Changes to schools, memberships and grades appear here."
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Who</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Record</TableHead>
                <TableHead>Details</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(rows ?? []).map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="text-muted-foreground text-xs whitespace-nowrap">
                    {formatDateTime(r.created_at, timeZone)}
                  </TableCell>
                  <TableCell className="text-sm">
                    {r.actor_id ? (actorName.get(r.actor_id) ?? 'Unknown user') : 'System'}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{r.action}</Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground text-xs">
                    {r.entity_type
                      ? `${r.entity_type}${r.entity_id ? ` · ${r.entity_id.slice(0, 8)}` : ''}`
                      : '—'}
                  </TableCell>
                  <TableCell
                    className="text-muted-foreground max-w-[320px] truncate font-mono text-xs"
                    title={JSON.stringify(r.metadata)}
                  >
                    {Object.keys((r.metadata ?? {}) as object).length
                      ? JSON.stringify(r.metadata)
                      : '—'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
