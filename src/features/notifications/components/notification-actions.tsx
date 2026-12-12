'use client';

import * as React from 'react';
import { Check, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useActionRunner } from '@/components/forms/use-action';
import {
  deleteNotificationAction,
  markAllNotificationsReadAction,
  markNotificationReadAction,
} from '@/features/notifications/actions';

export function NotificationActions({ unreadCount }: { unreadCount: number }) {
  const { run, pending } = useActionRunner();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={pending || unreadCount === 0}
      onClick={() =>
        run(() => markAllNotificationsReadAction(), { success: 'All notifications marked as read' })
      }
    >
      <Check /> Mark all as read
    </Button>
  );
}

export function NotificationRowActions({ id, isRead }: { id: string; isRead: boolean }) {
  const { run, pending } = useActionRunner();
  const [confirming, setConfirming] = React.useState(false);
  return (
    <div className="flex shrink-0 items-center gap-1">
      {!isRead && (
        <Button
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={() => run(() => markNotificationReadAction(id))}
        >
          Mark read
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon"
        aria-label="Delete notification"
        disabled={pending}
        onClick={() => setConfirming(true)}
      >
        <Trash2 />
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Delete this notification?"
        description="It will be removed from your list. This cannot be undone."
        confirmLabel="Delete"
        destructive
        loading={pending}
        onConfirm={() =>
          run(() => deleteNotificationAction(id), {
            success: 'Notification deleted',
            onSuccess: () => setConfirming(false),
          })
        }
      />
    </div>
  );
}
