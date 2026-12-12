'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { fail, ok, type ActionResult } from '@/lib/action';
import { getAuthUser } from '@/lib/auth/session';
import { uuidSchema } from '@/lib/validations/common';
import { userFacing } from '@/lib/server/guard';

async function currentUserId() {
  const user = await getAuthUser();
  return user && user.email_confirmed_at ? user.id : null;
}

/** Marks one notification read. The row must belong to the signed-in user (also enforced by RLS). */
export async function markNotificationReadAction(id: string): Promise<ActionResult> {
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) return fail('That notification could not be found.');
  const userId = await currentUserId();
  if (!userId) return fail('Your session has ended. Sign in again.');
  const supabase = await createClient();
  const { error } = await supabase
    .from('notifications')
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq('id', parsed.data)
    .eq('user_id', userId)
    .eq('is_read', false);
  if (error) return fail(userFacing(error, 'The notification could not be updated.'));
  revalidatePath('/notifications');
  return ok();
}

export async function markAllNotificationsReadAction(): Promise<ActionResult<{ updated: number }>> {
  const userId = await currentUserId();
  if (!userId) return fail('Your session has ended. Sign in again.');
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('notifications')
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('is_read', false)
    .select('id');
  if (error) return fail(userFacing(error, 'Notifications could not be updated.'));
  revalidatePath('/notifications');
  return ok({ updated: data?.length ?? 0 });
}

export async function deleteNotificationAction(id: string): Promise<ActionResult> {
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) return fail('That notification could not be found.');
  const userId = await currentUserId();
  if (!userId) return fail('Your session has ended. Sign in again.');
  const supabase = await createClient();
  const { error } = await supabase
    .from('notifications')
    .delete()
    .eq('id', parsed.data)
    .eq('user_id', userId);
  if (error) return fail(userFacing(error, 'The notification could not be deleted.'));
  revalidatePath('/notifications');
  return ok();
}
