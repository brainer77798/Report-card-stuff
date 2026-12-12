'use server';

import { revalidatePath } from 'next/cache';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';
import { createClient } from '@/lib/supabase/server';
import { fail, ok, zodFail, type ActionResult } from '@/lib/action';
import { authorize, run, userFacing } from '@/lib/server/guard';
import { getAppContext } from '@/lib/auth/session';
import { zonedToUtcIso } from '@/lib/calculations/dates';
import { eventSchema, nullIfEmpty } from '@/lib/validations/domain';
import { uuidSchema } from '@/lib/validations/common';

type Supa = SupabaseClient<Database>;

/** Turns the form's date and time (in the user's timezone) into UTC instants. All-day events cover the whole day. */
function window(
  v: { date: string; startTime: string; endTime: string; allDay: boolean },
  tz: string,
) {
  if (v.allDay) {
    return {
      startsAt: zonedToUtcIso(v.date, '00:00', tz),
      endsAt: zonedToUtcIso(v.date, '23:59', tz),
    };
  }
  return {
    startsAt: zonedToUtcIso(v.date, v.startTime, tz),
    endsAt: zonedToUtcIso(v.date, v.endTime, tz),
  };
}

async function userTimeZone(supabase: Supa, userId: string): Promise<string> {
  const { data } = await supabase
    .from('profiles')
    .select('timezone')
    .eq('id', userId)
    .maybeSingle();
  return data?.timezone ?? 'UTC';
}

/** Private events need only school membership. Class and school events need the matching planner permission. */
async function authorizeVisibility(visibility: 'private' | 'class' | 'school') {
  const ctx = await getAppContext();
  if (!ctx?.school) throw new Error('NO_SCHOOL');
  if (visibility === 'class') await authorize('planner.class_events');
  if (visibility === 'school') await authorize('planner.school_events');
  return ctx;
}

function reminderMinutes(reminder: 'none' | '15' | '60' | '1440'): number | null {
  return reminder === 'none' ? null : Number(reminder);
}

async function writeReminder(
  supabase: Supa,
  eventId: string,
  schoolId: string,
  userId: string,
  startsAt: string,
  minutes: number | null,
) {
  if (minutes === null) return null;
  const remindAt = new Date(new Date(startsAt).getTime() - minutes * 60_000).toISOString();
  const { error } = await supabase
    .from('planner_reminders')
    .insert({ school_id: schoolId, event_id: eventId, user_id: userId, remind_at: remindAt });
  return error;
}

export async function createPlannerEventAction(
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const parsed = eventSchema.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    const v = parsed.data;
    let ctx;
    try {
      ctx = await authorizeVisibility(v.visibility);
    } catch (e) {
      if (e instanceof Error && e.message === 'NO_SCHOOL')
        return fail('Choose a school before adding planner events.');
      throw e;
    }
    const supabase = await createClient();
    const tz = await userTimeZone(supabase, ctx.user.id);
    const w = window(v, tz);
    if (new Date(w.endsAt) < new Date(w.startsAt)) return fail('The end must be after the start.');
    const schoolId = ctx.school!.schoolId;
    const { data, error } = await supabase
      .from('planner_events')
      .insert({
        school_id: schoolId,
        created_by: ctx.user.id,
        title: v.title,
        description: nullIfEmpty(v.description ?? ''),
        starts_at: w.startsAt,
        ends_at: w.endsAt,
        all_day: v.allDay,
        timezone: tz,
        category: v.category,
        visibility: v.visibility,
        class_id: v.visibility === 'class' ? nullIfEmpty(v.classId) : null,
      })
      .select('id')
      .single();
    if (error || !data) return fail(userFacing(error, 'The event could not be saved.'));
    const reminderError = await writeReminder(
      supabase,
      data.id,
      schoolId,
      ctx.user.id,
      w.startsAt,
      reminderMinutes(v.reminder),
    );
    if (reminderError)
      return fail(
        'The event was saved, but its reminder could not be set. Edit the event to try again.',
      );
    revalidatePath('/planner');
    return ok({ id: data.id });
  });
}

export async function updatePlannerEventAction(
  eventId: string,
  input: unknown,
): Promise<ActionResult> {
  return run(async () => {
    const id = uuidSchema.safeParse(eventId);
    if (!id.success) return fail('That event could not be found.');
    const parsed = eventSchema.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    const v = parsed.data;
    let ctx;
    try {
      ctx = await authorizeVisibility(v.visibility);
    } catch (e) {
      if (e instanceof Error && e.message === 'NO_SCHOOL')
        return fail('Choose a school before editing planner events.');
      throw e;
    }
    const supabase = await createClient();
    const tz = await userTimeZone(supabase, ctx.user.id);
    const w = window(v, tz);
    const { data, error } = await supabase
      .from('planner_events')
      .update({
        title: v.title,
        description: nullIfEmpty(v.description ?? ''),
        starts_at: w.startsAt,
        ends_at: w.endsAt,
        all_day: v.allDay,
        timezone: tz,
        category: v.category,
        visibility: v.visibility,
        class_id: v.visibility === 'class' ? nullIfEmpty(v.classId) : null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id.data)
      .eq('created_by', ctx.user.id)
      .select('id');
    if (error) return fail(userFacing(error, 'The event could not be saved.'));
    if (!data?.length) return fail('Only the person who created an event can change it.');
    // Replace the reminder: remove pending ones for this user, then add the new one.
    await supabase
      .from('planner_reminders')
      .delete()
      .eq('event_id', id.data)
      .eq('user_id', ctx.user.id)
      .is('sent_at', null);
    const reminderError = await writeReminder(
      supabase,
      id.data,
      ctx.school!.schoolId,
      ctx.user.id,
      w.startsAt,
      reminderMinutes(v.reminder),
    );
    if (reminderError) return fail('The event was saved, but its reminder could not be updated.');
    revalidatePath('/planner');
    return ok();
  });
}

export async function deletePlannerEventAction(eventId: string): Promise<ActionResult> {
  return run(async () => {
    const id = uuidSchema.safeParse(eventId);
    if (!id.success) return fail('That event could not be found.');
    const ctx = await getAppContext();
    if (!ctx) return fail('Your session has ended. Sign in again.');
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('planner_events')
      .delete()
      .eq('id', id.data)
      .eq('created_by', ctx.user.id)
      .select('id');
    if (error) return fail(userFacing(error, 'The event could not be deleted.'));
    if (!data?.length) return fail('Only the person who created an event can delete it.');
    revalidatePath('/planner');
    return ok();
  });
}
