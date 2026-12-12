import Link from 'next/link';
import { Bell } from 'lucide-react';
import { requireContext } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { formatDateTime } from '@/lib/utils';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { EmptyState, PageHeader } from '@/components/ui/feedback';
import {
  NotificationActions,
  NotificationRowActions,
} from '@/features/notifications/components/notification-actions';

export const metadata = { title: 'Notifications' };

const PAGE = 50;

export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string }>;
}) {
  const sp = await searchParams;
  const ctx = await requireContext({ needSchool: false });
  const supabase = await createClient();
  const unreadOnly = sp.filter === 'unread';

  let query = supabase
    .from('notifications')
    .select('id, type, title, body, link, is_read, created_at', { count: 'exact' })
    .eq('user_id', ctx.user.id)
    .order('created_at', { ascending: false })
    .limit(PAGE);
  if (unreadOnly) query = query.eq('is_read', false);
  const { data: items, count } = await query;

  const { data: school } = ctx.school
    ? await supabase.from('schools').select('timezone').eq('id', ctx.school.schoolId).maybeSingle()
    : { data: null };
  const timeZone = school?.timezone ?? ctx.profile.timezone ?? 'UTC';
  const rows = items ?? [];
  const unread = rows.filter((r) => !r.is_read).length;

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Notifications"
        description="Updates about your classes, grades and reminders. They stay here until you delete them."
        actions={<NotificationActions unreadCount={unread} />}
      />

      <nav aria-label="Filter notifications" className="flex gap-1">
        {[
          { key: 'all', label: 'All', href: '/notifications' },
          { key: 'unread', label: 'Unread', href: '/notifications?filter=unread' },
        ].map((f) => (
          <Link
            key={f.key}
            href={f.href}
            aria-current={(f.key === 'unread') === unreadOnly ? 'page' : undefined}
            className={cn(
              'rounded-full border px-3 py-1 text-sm transition-colors',
              (f.key === 'unread') === unreadOnly
                ? 'border-primary bg-primary/10 font-medium'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {f.label}
          </Link>
        ))}
      </nav>

      {rows.length === 0 ? (
        <EmptyState
          icon={<Bell className="size-5" />}
          title={unreadOnly ? 'Nothing unread' : 'No notifications yet'}
          description="You will see updates about your classes here."
        />
      ) : (
        <ul className="grid gap-2" aria-label="Notifications">
          {rows.map((n) => (
            <li
              key={n.id}
              className={cn(
                'flex items-start justify-between gap-4 rounded-xl border p-4',
                !n.is_read && 'border-primary/40 bg-primary/5',
              )}
            >
              <div className="grid min-w-0 gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  {!n.is_read && (
                    <span className="bg-primary size-2 rounded-full" aria-label="Unread" />
                  )}
                  <p className="font-medium">{n.title}</p>
                  <Badge variant="outline" className="capitalize">
                    {n.type}
                  </Badge>
                </div>
                {n.body && <p className="text-muted-foreground text-sm">{n.body}</p>}
                <p className="text-muted-foreground text-xs">
                  {formatDateTime(n.created_at, timeZone)}
                  {n.link && (
                    <>
                      {' · '}
                      <Link href={n.link} className="underline">
                        Open
                      </Link>
                    </>
                  )}
                </p>
              </div>
              <NotificationRowActions id={n.id} isRead={n.is_read} />
            </li>
          ))}
        </ul>
      )}

      {count !== null && count > rows.length && (
        <p className="text-muted-foreground text-xs">
          Showing the latest {rows.length} of {count}. Older notifications are kept until you delete
          them.
        </p>
      )}
    </div>
  );
}
