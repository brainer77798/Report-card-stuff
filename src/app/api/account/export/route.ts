import { NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * Downloads the signed-in user's own records. Every query runs with the user's session, so RLS limits the result to
 * rows they can already see. Nothing here widens access.
 */
export async function GET() {
  const user = await getAuthUser();
  if (!user || !user.email_confirmed_at) {
    return NextResponse.json({ error: 'Sign in to download your data.' }, { status: 401 });
  }
  const supabase = await createClient();

  const [
    profile,
    memberships,
    notifications,
    prefs,
    students,
    planner,
    attendance,
    results,
    termGrades,
  ] = await Promise.all([
    supabase
      .from('profiles')
      .select(
        'id, email, full_name, job_title, bio, teaching_subjects, timezone, locale, theme, signup_intent, created_at',
      )
      .eq('id', user.id)
      .maybeSingle(),
    supabase
      .from('school_memberships')
      .select('school_id, role, status, created_at')
      .eq('user_id', user.id),
    supabase
      .from('notifications')
      .select('type, title, body, link, is_read, created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(1000),
    supabase
      .from('notification_preferences')
      .select('assignments, deadlines, grades, feedback, attendance, reminders, announcements')
      .eq('user_id', user.id)
      .maybeSingle(),
    supabase
      .from('students')
      .select('id, school_id, student_number, full_name, date_of_birth, status')
      .eq('user_id', user.id),
    supabase
      .from('planner_events')
      .select('title, description, starts_at, ends_at, all_day, timezone, category, visibility')
      .eq('created_by', user.id)
      .limit(2000),
    supabase
      .from('attendance_records')
      .select('attendance_date, status, note, class_id')
      .order('attendance_date', { ascending: false })
      .limit(5000),
    supabase
      .from('assessment_results')
      .select('assignment_id, score, status, is_late, is_published, graded_at')
      .eq('is_published', true)
      .limit(5000),
    supabase
      .from('term_grades')
      .select('class_subject_id, term_id, percentage, letter, gpa_points, breakdown, created_at')
      .limit(2000),
  ]);

  const body = {
    exported_at: new Date().toISOString(),
    note: 'Contains only records your account can access in the service. Other people’s records are not included.',
    profile: profile.data,
    school_memberships: memberships.data ?? [],
    notification_preferences: prefs.data ?? null,
    notifications: notifications.data ?? [],
    student_records: students.data ?? [],
    planner_events_you_created: planner.data ?? [],
    attendance: attendance.data ?? [],
    published_assignment_results: results.data ?? [],
    published_term_grades: termGrades.data ?? [],
  };

  return new NextResponse(JSON.stringify(body, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': 'attachment; filename="gradepilot-my-data.json"',
      'Cache-Control': 'no-store',
    },
  });
}
