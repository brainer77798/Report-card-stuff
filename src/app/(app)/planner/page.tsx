import { requireContext } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { addDays, utcIsoToZoned } from '@/lib/calculations/dates';
import { can } from '@/lib/permissions';
import { PageHeader, Notice } from '@/components/ui/feedback';
import {
  PlannerCalendar,
  type PlannerEventView,
} from '@/features/planner/components/planner-calendar';

export const metadata = { title: 'Planner' };

export default async function PlannerPage() {
  const ctx = await requireContext({ allow: ['school_admin', 'teacher', 'student'] });
  const supabase = await createClient();
  const sid = ctx.school!.schoolId;

  const [{ data: profile }, { data: school }, { data: classes }] = await Promise.all([
    supabase.from('profiles').select('timezone').eq('id', ctx.user.id).maybeSingle(),
    supabase.from('schools').select('timezone').eq('id', sid).maybeSingle(),
    supabase
      .from('classes')
      .select('id, name')
      .eq('school_id', sid)
      .eq('status', 'active')
      .order('name'),
  ]);
  const tz = profile?.timezone ?? school?.timezone ?? 'UTC';

  // Load a window around today; FullCalendar's own navigation is limited to what is loaded here.
  const today = new Date();
  const from = addDays(utcIsoToZoned(today.toISOString(), tz).date, -62);
  const to = addDays(utcIsoToZoned(today.toISOString(), tz).date, 120);
  const { data: rows } = await supabase
    .from('planner_events')
    .select(
      'id, title, description, starts_at, ends_at, all_day, category, visibility, class_id, created_by',
    )
    .gte('starts_at', `${from}T00:00:00Z`)
    .lte('starts_at', `${to}T23:59:59Z`)
    .order('starts_at')
    .limit(1000);

  const { data: reminders } = await supabase
    .from('planner_reminders')
    .select('event_id, remind_at')
    .eq('user_id', ctx.user.id)
    .is('sent_at', null);
  const reminderFiresAtByEvent = new Map<string, number>();
  for (const r of reminders ?? []) {
    // The reminder row stores the instant it fires (ms); minutes-before is recovered once the event start is known.
    reminderFiresAtByEvent.set(r.event_id, new Date(r.remind_at).getTime());
  }

  const events: PlannerEventView[] = (rows ?? []).map((e) => {
    const start = utcIsoToZoned(e.starts_at, tz);
    const end = utcIsoToZoned(e.ends_at, tz);
    const firesAt = reminderFiresAtByEvent.get(e.id);
    let reminder: PlannerEventView['reminder'] = 'none';
    if (firesAt !== undefined) {
      const diff = Math.round((new Date(e.starts_at).getTime() - firesAt) / 60_000);
      reminder = diff === 15 ? '15' : diff === 60 ? '60' : diff === 1440 ? '1440' : 'none';
    }
    return {
      id: e.id,
      title: e.title,
      description: e.description ?? '',
      startLocal: `${start.date}T${start.time}`,
      endLocal: `${end.date}T${end.time}`,
      allDay: e.all_day,
      category: e.category,
      visibility: e.visibility,
      classId: e.class_id,
      reminder,
      mine: e.created_by === ctx.user.id,
    };
  });

  const canClassEvents = can(ctx.roles, 'planner.class_events');
  const canSchoolEvents = can(ctx.roles, 'planner.school_events');

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Planner"
        description={`Times shown in ${tz.replaceAll('_', ' ')}. Select a day to add an event, or select an event to edit it.`}
      />
      {reminders === null && <Notice tone="warning">Reminders could not be loaded.</Notice>}
      <PlannerCalendar
        events={events}
        classes={(classes ?? []).map((c) => ({ id: c.id, name: c.name }))}
        canClassEvents={canClassEvents}
        canSchoolEvents={canSchoolEvents}
      />
    </div>
  );
}
