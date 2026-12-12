-- GradePilot • 0008 privileges. Defence in depth beneath RLS: API roles get only the table and
-- COLUMN privileges the application needs. Privileged columns (roles, status, publication flags,
-- ownership links) are never writable through the Data API.

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated, service_role;

grant select on public.profiles, public.schools, public.school_memberships, public.school_invitations,
  public.academic_years, public.academic_terms, public.subjects, public.classes, public.students,
  public.class_enrollments, public.class_subjects, public.teacher_assignments, public.grading_scales,
  public.grading_scale_levels, public.grading_categories, public.assignments, public.assignment_attachments,
  public.grade_publications, public.assessment_results, public.grade_comments, public.grade_history,
  public.term_grades, public.attendance_records, public.planner_events, public.planner_reminders,
  public.notifications, public.notification_preferences, public.report_exports, public.audit_logs
  to authenticated;

grant update (full_name, avatar_path, job_title, bio, teaching_subjects, timezone, locale, theme, onboarding_completed_at)
  on public.profiles to authenticated;

grant insert on public.schools to authenticated; -- RLS: platform admin only
grant update (name, contact_email, contact_phone, address, country, timezone, logo_path, default_grading_scale_id, status, settings)
  on public.schools to authenticated;

grant insert on public.school_memberships to authenticated; -- RLS: platform admin only
grant update (status) on public.school_memberships to authenticated;
grant delete on public.school_memberships to authenticated;

grant insert (school_id, email, role, student_id, invited_by) on public.school_invitations to authenticated;
grant update (status) on public.school_invitations to authenticated;
grant delete on public.school_invitations to authenticated;

grant insert, update, delete on public.academic_years, public.academic_terms, public.subjects,
  public.classes, public.class_subjects, public.teacher_assignments, public.grading_scales,
  public.grading_scale_levels, public.grading_categories to authenticated;

grant insert (school_id, user_id, student_number, full_name, email, grade_level, enrollment_date, status, avatar_path, created_by)
  on public.students to authenticated;
grant update (student_number, full_name, email, grade_level, enrollment_date, status, avatar_path) on public.students to authenticated;
grant delete on public.students to authenticated;

grant insert (school_id, class_id, student_id, enrolled_on, created_by) on public.class_enrollments to authenticated;
grant update (status, left_on) on public.class_enrollments to authenticated;
grant delete on public.class_enrollments to authenticated;

grant insert (school_id, class_subject_id, term_id, category_id, kind, title, description, due_at, max_points, weight,
              allow_extra_credit, allow_submissions, status, created_by)
  on public.assignments to authenticated;
grant update (term_id, category_id, kind, title, description, due_at, max_points, weight, allow_extra_credit, allow_submissions, status)
  on public.assignments to authenticated;
grant delete on public.assignments to authenticated;

grant insert (school_id, assignment_id, storage_path, file_name, mime_type, size_bytes, uploaded_by)
  on public.assignment_attachments to authenticated;
grant delete on public.assignment_attachments to authenticated;

-- is_published / publication_id / progress are deliberately NOT writable: publishing goes through RPCs.
grant insert (school_id, assignment_id, student_id, score, status, is_late) on public.assessment_results to authenticated;
grant update (score, status, is_late) on public.assessment_results to authenticated;

grant insert (school_id, result_id, author_id, body, visible_to_student) on public.grade_comments to authenticated;
grant update (body, visible_to_student) on public.grade_comments to authenticated;
grant delete on public.grade_comments to authenticated;

grant insert (school_id, class_id, student_id, attendance_date, status, note, recorded_by, updated_by) on public.attendance_records to authenticated;
grant update (status, note, updated_by) on public.attendance_records to authenticated;
grant delete on public.attendance_records to authenticated;

grant insert (school_id, created_by, title, description, starts_at, ends_at, all_day, timezone, category, class_id, visibility)
  on public.planner_events to authenticated;
grant update (title, description, starts_at, ends_at, all_day, timezone, category, class_id, visibility) on public.planner_events to authenticated;
grant delete on public.planner_events to authenticated;
grant insert (school_id, event_id, user_id, remind_at), delete on public.planner_reminders to authenticated;

grant update (is_read, read_at) on public.notifications to authenticated;
grant delete on public.notifications to authenticated;
grant insert (user_id), update (assignments, deadlines, grades, feedback, attendance, reminders, announcements, updated_at)
  on public.notification_preferences to authenticated;

grant insert (school_id, requested_by, report_kind, format, params, status, storage_path, row_count) on public.report_exports to authenticated;

-- RPC surface
grant execute on function
  public.create_school(text, text, text, text, text, text, date, date),
  public.accept_invitation(text),
  public.assign_subject_to_class(uuid, uuid, uuid),
  public.replace_grading_categories(uuid, jsonb),
  public.publish_assignment_results(uuid),
  public.unpublish_assignment_results(uuid),
  public.publish_term_grades(uuid, uuid, jsonb, text),
  public.correct_grade(uuid, numeric, public.result_status, boolean, text),
  public.student_set_progress(uuid, text),
  public.send_announcement(uuid, uuid, text, text),
  public.platform_overview(),
  public.platform_add_school_admin(uuid, text),
  public.my_assignment_progress(),
  public.analytics_grade_distribution(uuid, uuid, uuid),
  public.analytics_subject_averages(uuid, uuid, uuid),
  public.analytics_attendance_by_week(uuid, uuid, date, date),
  public.analytics_assignment_stats(uuid)
  to authenticated;

grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
