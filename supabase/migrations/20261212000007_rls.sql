-- GradePilot • 0007 Row Level Security.
-- Every application table has RLS enabled. Policies call the non-recursive helpers in `private`.
-- Roles: students see only their own *published* academic records; teachers see classes they are
-- assigned to; school admins see their school; platform admins get narrow, explicit platform access.

do $$
declare t text;
begin
  foreach t in array array[
    'profiles','schools','school_memberships','school_invitations','academic_years','academic_terms','subjects','classes',
    'students','class_enrollments','class_subjects','teacher_assignments','grading_scales','grading_scale_levels',
    'grading_categories','assignments','assignment_attachments','grade_publications','assessment_results','grade_comments',
    'grade_history','term_grades','attendance_records','planner_events','planner_reminders','notifications',
    'notification_preferences','report_exports','audit_logs','rate_limits'
  ] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- profiles ------------------------------------------------------------------------------------
create policy profiles_select on public.profiles for select to authenticated
  using (private.can_view_profile(id));
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = (select auth.uid()) and private.is_active_user())
  with check (id = (select auth.uid()));

-- schools -------------------------------------------------------------------------------------
create policy schools_select on public.schools for select to authenticated
  using (private.is_school_member(id) or private.is_platform_admin());
create policy schools_insert_platform on public.schools for insert to authenticated
  with check (private.is_platform_admin());
create policy schools_update on public.schools for update to authenticated
  using (private.has_school_role(id, 'school_admin') or private.is_platform_admin())
  with check (private.has_school_role(id, 'school_admin') or private.is_platform_admin());

-- memberships ---------------------------------------------------------------------------------
create policy memberships_select on public.school_memberships for select to authenticated
  using ((user_id = (select auth.uid()) and private.is_active_user())
         or private.has_school_role(school_id, 'school_admin') or private.is_platform_admin());
create policy memberships_insert_platform on public.school_memberships for insert to authenticated
  with check (private.is_platform_admin());
create policy memberships_update_admin on public.school_memberships for update to authenticated
  using (private.has_school_role(school_id, 'school_admin') or private.is_platform_admin())
  with check (private.has_school_role(school_id, 'school_admin') or private.is_platform_admin());
create policy memberships_delete on public.school_memberships for delete to authenticated
  using (private.has_school_role(school_id, 'school_admin') or private.is_platform_admin()
         or (user_id = (select auth.uid()) and role <> 'school_admin'));

-- invitations ---------------------------------------------------------------------------------
create policy invitations_select on public.school_invitations for select to authenticated
  using (private.has_school_role(school_id, 'school_admin')
         or (invited_by = (select auth.uid()) and private.is_school_staff(school_id)));
create policy invitations_insert on public.school_invitations for insert to authenticated
  with check (invited_by = (select auth.uid()) and (
    private.has_school_role(school_id, 'school_admin')
    or (role = 'student' and private.has_school_role(school_id, 'teacher'))));
create policy invitations_update on public.school_invitations for update to authenticated
  using (private.has_school_role(school_id, 'school_admin') or invited_by = (select auth.uid()))
  with check (private.has_school_role(school_id, 'school_admin') or invited_by = (select auth.uid()));
create policy invitations_delete on public.school_invitations for delete to authenticated
  using (private.has_school_role(school_id, 'school_admin'));

-- academic structure --------------------------------------------------------------------------
create policy years_select on public.academic_years for select to authenticated using (private.is_school_member(school_id));
create policy years_write on public.academic_years for all to authenticated
  using (private.has_school_role(school_id, 'school_admin')) with check (private.has_school_role(school_id, 'school_admin'));
create policy terms_select on public.academic_terms for select to authenticated using (private.is_school_member(school_id));
create policy terms_write on public.academic_terms for all to authenticated
  using (private.has_school_role(school_id, 'school_admin')) with check (private.has_school_role(school_id, 'school_admin'));
create policy subjects_select on public.subjects for select to authenticated using (private.is_school_member(school_id));
create policy subjects_write on public.subjects for all to authenticated
  using (private.has_school_role(school_id, 'school_admin')) with check (private.has_school_role(school_id, 'school_admin'));

create policy classes_select on public.classes for select to authenticated
  using (private.staff_can_access_class(id) or private.student_in_class(id));
create policy classes_write on public.classes for all to authenticated
  using (private.has_school_role(school_id, 'school_admin')) with check (private.has_school_role(school_id, 'school_admin'));

create policy students_select on public.students for select to authenticated
  using (private.staff_can_access_student(id) or private.is_own_student(id)
         or (created_by = (select auth.uid()) and private.is_school_staff(school_id)));
create policy students_insert on public.students for insert to authenticated
  with check (created_by = (select auth.uid()) and user_id is null and private.is_school_staff(school_id));
create policy students_update on public.students for update to authenticated
  using (private.staff_can_access_student(id) or (created_by = (select auth.uid()) and private.is_school_staff(school_id)))
  with check (private.is_school_staff(school_id));
create policy students_delete on public.students for delete to authenticated
  using (private.has_school_role(school_id, 'school_admin'));

create policy enrollments_select on public.class_enrollments for select to authenticated
  using (private.staff_can_access_class(class_id) or private.is_own_student(student_id));
create policy enrollments_insert on public.class_enrollments for insert to authenticated
  with check (private.staff_can_access_class(class_id)
              and (private.has_school_role(school_id, 'school_admin') or private.staff_can_access_student(student_id)
                   or exists (select 1 from public.students s where s.id = student_id and s.created_by = (select auth.uid()))));
create policy enrollments_update on public.class_enrollments for update to authenticated
  using (private.staff_can_access_class(class_id)) with check (private.staff_can_access_class(class_id));
create policy enrollments_delete on public.class_enrollments for delete to authenticated
  using (private.staff_can_access_class(class_id));

create policy class_subjects_select on public.class_subjects for select to authenticated
  using (private.staff_can_access_class(class_id) or private.student_in_class(class_id));
create policy class_subjects_write on public.class_subjects for all to authenticated
  using (private.has_school_role(school_id, 'school_admin')) with check (private.has_school_role(school_id, 'school_admin'));

create policy teacher_assignments_select on public.teacher_assignments for select to authenticated
  using (private.has_school_role(school_id, 'school_admin')
         or (teacher_id = (select auth.uid()) and private.is_active_user())
         or private.student_in_class_subject(class_subject_id));
create policy teacher_assignments_write on public.teacher_assignments for all to authenticated
  using (private.has_school_role(school_id, 'school_admin')) with check (private.has_school_role(school_id, 'school_admin'));

-- grading configuration ------------------------------------------------------------------------
create policy scales_select on public.grading_scales for select to authenticated using (private.is_school_member(school_id));
create policy scales_write on public.grading_scales for all to authenticated
  using (private.has_school_role(school_id, 'school_admin')) with check (private.has_school_role(school_id, 'school_admin'));
create policy scale_levels_select on public.grading_scale_levels for select to authenticated using (private.is_school_member(school_id));
create policy scale_levels_write on public.grading_scale_levels for all to authenticated
  using (private.has_school_role(school_id, 'school_admin')) with check (private.has_school_role(school_id, 'school_admin'));

create policy categories_select on public.grading_categories for select to authenticated
  using (private.manages_class_subject(class_subject_id) or private.student_in_class_subject(class_subject_id));
create policy categories_write on public.grading_categories for all to authenticated
  using (private.manages_class_subject(class_subject_id)) with check (private.manages_class_subject(class_subject_id));

-- assignments ---------------------------------------------------------------------------------
create policy assignments_select on public.assignments for select to authenticated
  using (private.manages_class_subject(class_subject_id)
         or (status = 'published' and private.student_in_class_subject(class_subject_id)));
create policy assignments_insert on public.assignments for insert to authenticated
  with check (created_by = (select auth.uid()) and private.manages_class_subject(class_subject_id));
create policy assignments_update on public.assignments for update to authenticated
  using (private.manages_class_subject(class_subject_id)) with check (private.manages_class_subject(class_subject_id));
create policy assignments_delete on public.assignments for delete to authenticated
  using (private.manages_class_subject(class_subject_id) and status = 'draft');

create policy attachments_select on public.assignment_attachments for select to authenticated
  using (exists (select 1 from public.assignments a where a.id = assignment_id));
create policy attachments_insert on public.assignment_attachments for insert to authenticated
  with check (uploaded_by = (select auth.uid()) and private.manages_assignment(assignment_id));
create policy attachments_delete on public.assignment_attachments for delete to authenticated
  using (private.manages_assignment(assignment_id));

-- results, comments, history, publications ----------------------------------------------------
create policy results_select on public.assessment_results for select to authenticated
  using (private.manages_assignment(assignment_id)
         or (is_published and private.is_own_student(student_id) and private.assignment_published(assignment_id)));
create policy results_insert on public.assessment_results for insert to authenticated
  with check (private.manages_assignment(assignment_id)
              and exists (select 1 from public.assignments a join public.class_subjects cs on cs.id = a.class_subject_id
                          where a.id = assignment_id and private.is_enrolled(cs.class_id, student_id)));
create policy results_update on public.assessment_results for update to authenticated
  using (private.manages_assignment(assignment_id)) with check (private.manages_assignment(assignment_id));

create policy comments_select on public.grade_comments for select to authenticated
  using (exists (select 1 from public.assessment_results r where r.id = result_id)
         and (visible_to_student or private.is_school_staff(school_id)));
create policy comments_insert on public.grade_comments for insert to authenticated
  with check (author_id = (select auth.uid())
              and exists (select 1 from public.assessment_results r where r.id = result_id and private.manages_assignment(r.assignment_id)));
create policy comments_update on public.grade_comments for update to authenticated
  using (author_id = (select auth.uid()) and private.is_school_staff(school_id))
  with check (author_id = (select auth.uid()));
create policy comments_delete on public.grade_comments for delete to authenticated
  using (author_id = (select auth.uid()) and private.is_school_staff(school_id));

create policy history_select on public.grade_history for select to authenticated
  using (private.manages_assignment(assignment_id));
create policy publications_select on public.grade_publications for select to authenticated
  using (private.manages_class_subject(class_subject_id));
create policy term_grades_select on public.term_grades for select to authenticated
  using (private.manages_class_subject(class_subject_id)
         or (private.is_own_student(student_id) and private.publication_active(publication_id)));

-- attendance ----------------------------------------------------------------------------------
create policy attendance_select on public.attendance_records for select to authenticated
  using (private.staff_can_access_class(class_id) or private.is_own_student(student_id));
create policy attendance_insert on public.attendance_records for insert to authenticated
  with check (private.staff_can_access_class(class_id) and private.is_enrolled(class_id, student_id)
              and recorded_by = (select auth.uid()));
create policy attendance_update on public.attendance_records for update to authenticated
  using (private.staff_can_access_class(class_id)) with check (private.staff_can_access_class(class_id));
create policy attendance_delete on public.attendance_records for delete to authenticated
  using (private.staff_can_access_class(class_id));

-- planner -------------------------------------------------------------------------------------
create policy events_select on public.planner_events for select to authenticated
  using (private.can_view_event(created_by, visibility, class_id, school_id));
create policy events_insert on public.planner_events for insert to authenticated
  with check (created_by = (select auth.uid()) and private.is_school_member(school_id) and (
    visibility = 'private'
    or (visibility = 'class' and private.staff_can_access_class(class_id))
    or (visibility = 'school' and private.has_school_role(school_id, 'school_admin'))));
create policy events_update on public.planner_events for update to authenticated
  using ((created_by = (select auth.uid()) and private.is_active_user())
         or (visibility = 'school' and private.has_school_role(school_id, 'school_admin')))
  with check (private.is_school_member(school_id) and (
    visibility = 'private'
    or (visibility = 'class' and private.staff_can_access_class(class_id))
    or (visibility = 'school' and private.has_school_role(school_id, 'school_admin'))));
create policy events_delete on public.planner_events for delete to authenticated
  using ((created_by = (select auth.uid()) and private.is_active_user())
         or (visibility = 'school' and private.has_school_role(school_id, 'school_admin')));

create policy reminders_all on public.planner_reminders for all to authenticated
  using (user_id = (select auth.uid()) and private.is_active_user())
  with check (user_id = (select auth.uid()) and exists (select 1 from public.planner_events e where e.id = event_id));

-- notifications -------------------------------------------------------------------------------
create policy notifications_select on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) and private.is_active_user());
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = (select auth.uid()) and private.is_active_user()) with check (user_id = (select auth.uid()));
create policy notifications_delete on public.notifications for delete to authenticated
  using (user_id = (select auth.uid()) and private.is_active_user());
create policy notif_prefs_select on public.notification_preferences for select to authenticated
  using (user_id = (select auth.uid()) and private.is_active_user());
create policy notif_prefs_insert on public.notification_preferences for insert to authenticated
  with check (user_id = (select auth.uid()) and private.is_active_user());
create policy notif_prefs_update on public.notification_preferences for update to authenticated
  using (user_id = (select auth.uid()) and private.is_active_user()) with check (user_id = (select auth.uid()));

-- exports & audit -----------------------------------------------------------------------------
create policy exports_select on public.report_exports for select to authenticated
  using ((requested_by = (select auth.uid()) and private.is_active_user()) or private.has_school_role(school_id, 'school_admin'));
create policy exports_insert on public.report_exports for insert to authenticated
  with check (requested_by = (select auth.uid()) and private.is_school_member(school_id));
create policy audit_select on public.audit_logs for select to authenticated
  using (private.has_school_role(school_id, 'school_admin') or private.is_platform_admin());
-- rate_limits: RLS on, no policies → only service_role (which bypasses RLS) can touch it.

-- Student-safe progress lookup (the results table itself hides unpublished scores from students).
create function public.my_assignment_progress()
returns table (assignment_id uuid, progress text, submitted_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select r.assignment_id, r.progress, r.submitted_at
    from public.assessment_results r
    join public.students s on s.id = r.student_id
   where s.user_id = (select auth.uid()) and private.is_active_user();
$$;
