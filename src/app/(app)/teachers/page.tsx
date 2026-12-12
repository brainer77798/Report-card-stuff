import { requireContext } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState, PageHeader } from '@/components/ui/feedback';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDate } from '@/lib/utils';
import {
  InvitationForm,
  InvitationRowActions,
  MembershipRowActions,
} from '@/features/school/components/school-forms';

export const metadata = { title: 'Teachers and staff' };

const ROLE_LABEL: Record<string, string> = {
  school_admin: 'Administrator',
  teacher: 'Teacher',
  student: 'Student',
};

export default async function TeachersPage() {
  const ctx = await requireContext({ allow: ['school_admin'] });
  const sid = ctx.school!.schoolId;
  const supabase = await createClient();

  const [members, invitations, students] = await Promise.all([
    supabase
      .from('school_memberships')
      .select('id, role, status, user_id, profiles(full_name, email)')
      .eq('school_id', sid)
      .neq('role', 'student')
      .order('role')
      .order('created_at'),
    supabase
      .from('school_invitations')
      .select('id, role, email, status, expires_at, created_at')
      .eq('school_id', sid)
      .eq('status', 'pending')
      .order('created_at', { ascending: false }),
    supabase
      .from('students')
      .select('id, full_name')
      .eq('school_id', sid)
      .eq('status', 'active')
      .order('full_name')
      .limit(500),
  ]);

  const memberRows = members.data ?? [];

  return (
    <>
      <PageHeader
        title="Teachers and staff"
        description="Invite teachers and administrators, and manage who can reach this school's records."
      />

      <div className="grid gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Invite someone</CardTitle>
            <CardDescription>
              Invitations are single-use links with a 14-day lifetime. If you enter an email
              address, only that address can accept.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <InvitationForm
              canInviteAdmins
              students={(students.data ?? []).map((s) => ({ id: s.id, name: s.full_name }))}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Pending invitations</CardTitle>
            <CardDescription>Revoke any link you no longer want to be usable.</CardDescription>
          </CardHeader>
          <CardContent>
            {(invitations.data ?? []).length === 0 ? (
              <EmptyState
                title="No pending invitations"
                description="Invitations you create appear here until they are used or revoked."
              />
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Role</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Expires</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(invitations.data ?? []).map((i) => (
                      <TableRow key={i.id}>
                        <TableCell>{ROLE_LABEL[i.role] ?? i.role}</TableCell>
                        <TableCell className="text-muted-foreground text-sm">
                          {i.email ?? 'Any email (link only)'}
                        </TableCell>
                        <TableCell className="text-muted-foreground text-sm whitespace-nowrap">
                          {formatDate(i.expires_at)}
                        </TableCell>
                        <TableCell className="text-right">
                          <InvitationRowActions invitationId={i.id} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Members</CardTitle>
            <CardDescription>
              Suspended members keep their history but cannot sign in to this school.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {memberRows.length === 0 ? (
              <EmptyState
                title="No staff members yet"
                description="Invite a teacher to get started."
              />
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Role</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {memberRows.map((m) => {
                      const p = m.profiles as unknown as {
                        full_name: string;
                        email: string;
                      } | null;
                      const isSelf = m.user_id === ctx.user.id;
                      return (
                        <TableRow key={m.id}>
                          <TableCell>
                            <p className="font-medium">
                              {p?.full_name || 'Unnamed member'}
                              {isSelf && (
                                <span className="text-muted-foreground ml-2 text-xs">(you)</span>
                              )}
                            </p>
                            <p className="text-muted-foreground text-xs">{p?.email}</p>
                          </TableCell>
                          <TableCell>{ROLE_LABEL[m.role] ?? m.role}</TableCell>
                          <TableCell>
                            <Badge variant={m.status === 'active' ? 'success' : 'warning'}>
                              {m.status === 'active' ? 'Active' : 'Suspended'}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            {!isSelf && (
                              <MembershipRowActions membershipId={m.id} status={m.status} />
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
