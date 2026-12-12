-- GradePilot • 0006 RPC functions (multi-step operations that must be atomic).
-- SECURITY DEFINER functions authorise explicitly with the private helpers and always pin search_path.
-- Execute rights are granted to `authenticated` only (see 0008_grants).

------------------------------------------------------------------------------------------------
-- Tenancy
------------------------------------------------------------------------------------------------
create function public.create_school(
  p_name text,
  p_kind text default 'school',
  p_timezone text default 'UTC',
  p_contact_email text default null,
  p_country text default null,
  p_year_name text default null,
  p_year_start date default null,
  p_year_end date default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_school uuid;
  v_scale uuid;
  v_year uuid;
  v_days integer;
  v_count integer;
begin
  if v_uid is null or not private.is_active_user() then
    raise exception 'Verify your email address before creating a school' using errcode = '42501';
  end if;
  if p_kind not in ('school', 'individual') then raise exception 'Invalid school kind' using errcode = 'P0001'; end if;
  select count(*) into v_count from public.schools where created_by = v_uid;
  if v_count >= 5 and not private.is_platform_admin() then
    raise exception 'School limit reached for this account' using errcode = 'P0001';
  end if;

  insert into public.schools (name, kind, timezone, contact_email, country, created_by)
  values (btrim(p_name), p_kind, coalesce(nullif(p_timezone, ''), 'UTC'), nullif(btrim(p_contact_email), ''), nullif(btrim(p_country), ''), v_uid)
  returning id into v_school;

  insert into public.school_memberships (school_id, user_id, role) values (v_school, v_uid, 'school_admin');
  if p_kind = 'individual' then
    insert into public.school_memberships (school_id, user_id, role) values (v_school, v_uid, 'teacher');
  end if;

  insert into public.grading_scales (school_id, name, scale_type, is_default)
  values (v_school, 'Standard letter scale', 'letter', true) returning id into v_scale;
  insert into public.grading_scale_levels (school_id, scale_id, label, min_percent, gpa_points, is_passing, sort_order) values
    (v_school, v_scale, 'A+', 97, 4.0, true, 1), (v_school, v_scale, 'A', 93, 4.0, true, 2), (v_school, v_scale, 'A-', 90, 3.7, true, 3),
    (v_school, v_scale, 'B+', 87, 3.3, true, 4), (v_school, v_scale, 'B', 83, 3.0, true, 5), (v_school, v_scale, 'B-', 80, 2.7, true, 6),
    (v_school, v_scale, 'C+', 77, 2.3, true, 7), (v_school, v_scale, 'C', 73, 2.0, true, 8), (v_school, v_scale, 'C-', 70, 1.7, true, 9),
    (v_school, v_scale, 'D+', 67, 1.3, true, 10), (v_school, v_scale, 'D', 63, 1.0, true, 11), (v_school, v_scale, 'D-', 60, 0.7, true, 12),
    (v_school, v_scale, 'F', 0, 0.0, false, 13);
  update public.schools set default_grading_scale_id = v_scale where id = v_school;

  if p_year_name is not null and p_year_start is not null and p_year_end is not null then
    v_days := p_year_end - p_year_start;
    if v_days < 30 then raise exception 'An academic year must span at least 30 days' using errcode = 'P0001'; end if;
    insert into public.academic_years (school_id, name, starts_on, ends_on, is_current)
    values (v_school, btrim(p_year_name), p_year_start, p_year_end, true) returning id into v_year;
    insert into public.academic_terms (school_id, academic_year_id, name, starts_on, ends_on, sort_order, is_current) values
      (v_school, v_year, 'Term 1', p_year_start, p_year_start + v_days / 3, 1, current_date between p_year_start and p_year_start + v_days / 3),
      (v_school, v_year, 'Term 2', p_year_start + v_days / 3 + 1, p_year_start + 2 * v_days / 3, 2, current_date between p_year_start + v_days / 3 + 1 and p_year_start + 2 * v_days / 3),
      (v_school, v_year, 'Term 3', p_year_start + 2 * v_days / 3 + 1, p_year_end, 3, current_date between p_year_start + 2 * v_days / 3 + 1 and p_year_end);
  end if;

  perform private.audit(v_school, 'school.created', 'school', v_school::text, jsonb_build_object('kind', p_kind));
  return v_school;
end;
$$;

create function public.accept_invitation(p_token text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_inv public.school_invitations%rowtype;
  v_profile public.profiles%rowtype;
  v_student uuid;
begin
  if v_uid is null or not private.is_active_user() then
    raise exception 'Verify your email address before accepting an invitation' using errcode = '42501';
  end if;
  select * into v_profile from public.profiles where id = v_uid;
  select * into v_inv from public.school_invitations where token = btrim(p_token) for update;
  -- One generic message for every failure so tokens cannot be probed.
  if not found or v_inv.status <> 'pending' or v_inv.expires_at < now()
     or (v_inv.email is not null and lower(v_inv.email) <> lower(v_profile.email)) then
    raise exception 'This invitation is invalid, expired or was issued to a different email address' using errcode = 'P0001';
  end if;

  insert into public.school_memberships (school_id, user_id, role)
  values (v_inv.school_id, v_uid, v_inv.role)
  on conflict (school_id, user_id, role) do update set status = 'active';

  if v_inv.role = 'student' then
    if v_inv.student_id is not null then
      update public.students set user_id = v_uid
       where id = v_inv.student_id and (user_id is null or user_id = v_uid);
      if not found then
        raise exception 'This invitation is invalid, expired or was issued to a different email address' using errcode = 'P0001';
      end if;
    else
      select id into v_student from public.students where school_id = v_inv.school_id and user_id = v_uid;
      if v_student is null then
        insert into public.students (school_id, user_id, full_name, email, created_by)
        values (v_inv.school_id, v_uid, coalesce(nullif(v_profile.full_name, ''), 'Student'), v_profile.email, v_inv.invited_by);
      end if;
    end if;
  end if;

  update public.school_invitations
     set status = 'accepted', accepted_by = v_uid, accepted_at = now()
   where id = v_inv.id;
  return v_inv.school_id;
end;
$$;

------------------------------------------------------------------------------------------------
-- Academic structure (SECURITY INVOKER: RLS decides who may do each step)
------------------------------------------------------------------------------------------------
create function public.assign_subject_to_class(p_class_id uuid, p_subject_id uuid, p_teacher_id uuid default null)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_school uuid;
  v_cs uuid;
  v_scale uuid;
  v_template jsonb;
  v_item jsonb;
  v_i integer := 0;
begin
  select c.school_id into v_school from public.classes c where c.id = p_class_id;
  if v_school is null then raise exception 'Class not found' using errcode = 'P0001'; end if;
  select s.category_template into v_template from public.subjects s where s.id = p_subject_id and s.school_id = v_school;
  if v_template is null then raise exception 'Subject not found' using errcode = 'P0001'; end if;
  select sc.default_grading_scale_id into v_scale from public.schools sc where sc.id = v_school;

  insert into public.class_subjects (school_id, class_id, subject_id, grading_scale_id)
  values (v_school, p_class_id, p_subject_id, v_scale) returning id into v_cs;

  for v_item in select * from jsonb_array_elements(v_template) loop
    v_i := v_i + 1;
    insert into public.grading_categories (school_id, class_subject_id, name, weight, sort_order)
    values (v_school, v_cs, v_item ->> 'name', (v_item ->> 'weight')::numeric, v_i);
  end loop;

  if p_teacher_id is not null then
    insert into public.teacher_assignments (school_id, class_subject_id, teacher_id, created_by)
    values (v_school, v_cs, p_teacher_id, (select auth.uid()));
  end if;
  return v_cs;
end;
$$;

-- Atomically replace a class subject's category set. Weights must total exactly 100.
create function public.replace_grading_categories(p_class_subject_id uuid, p_categories jsonb)
returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  v_school uuid;
  v_total numeric;
  v_item jsonb;
  v_i integer := 0;
  v_keep uuid[] := '{}';
  v_id uuid;
begin
  select school_id into v_school from public.class_subjects where id = p_class_subject_id;
  if v_school is null then raise exception 'Class subject not found' using errcode = 'P0001'; end if;
  if jsonb_typeof(p_categories) <> 'array' or jsonb_array_length(p_categories) = 0 then
    raise exception 'At least one category is required' using errcode = 'P0001';
  end if;
  select coalesce(sum((e ->> 'weight')::numeric), 0) into v_total from jsonb_array_elements(p_categories) e;
  if abs(v_total - 100) > 0.001 then
    raise exception 'Category weights must total 100%% (currently %)', v_total using errcode = 'P0001';
  end if;

  for v_item in select * from jsonb_array_elements(p_categories) loop
    v_i := v_i + 1;
    v_id := nullif(v_item ->> 'id', '')::uuid;
    if v_id is not null then
      update public.grading_categories
         set name = v_item ->> 'name', weight = (v_item ->> 'weight')::numeric,
             drop_lowest = coalesce((v_item ->> 'drop_lowest')::smallint, 0), sort_order = v_i
       where id = v_id and class_subject_id = p_class_subject_id;
      if not found then raise exception 'Category not found' using errcode = 'P0001'; end if;
    else
      insert into public.grading_categories (school_id, class_subject_id, name, weight, drop_lowest, sort_order)
      values (v_school, p_class_subject_id, v_item ->> 'name', (v_item ->> 'weight')::numeric,
              coalesce((v_item ->> 'drop_lowest')::smallint, 0), v_i)
      returning id into v_id;
    end if;
    v_keep := v_keep || v_id;
  end loop;

  if exists (
    select 1 from public.assignments a
    where a.class_subject_id = p_class_subject_id and a.category_id is not null and a.category_id <> all (v_keep)
  ) then
    raise exception 'A removed category still has assignments; move them first' using errcode = 'P0001';
  end if;
  delete from public.grading_categories where class_subject_id = p_class_subject_id and id <> all (v_keep);
end;
$$;

------------------------------------------------------------------------------------------------
-- Grade publication and corrections
------------------------------------------------------------------------------------------------
create function public.publish_assignment_results(p_assignment_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  a public.assignments%rowtype;
  v_pub uuid;
  v_count integer;
  r record;
begin
  select * into a from public.assignments where id = p_assignment_id;
  if not found or not private.manages_class_subject(a.class_subject_id) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if a.status <> 'published' then
    raise exception 'Publish the assignment before publishing its grades' using errcode = 'P0001';
  end if;

  insert into public.grade_publications (school_id, class_subject_id, term_id, assignment_id, kind, version, config_snapshot, published_by)
  values (a.school_id, a.class_subject_id, a.term_id, a.id, 'assignment',
          coalesce((select max(version) from public.grade_publications where assignment_id = a.id), 0) + 1,
          private.grading_config_snapshot(a.class_subject_id), (select auth.uid()))
  returning id into v_pub;

  update public.assessment_results
     set is_published = true, published_at = now(), publication_id = v_pub
   where assignment_id = a.id and status in ('graded', 'excused', 'missing') and not is_published;
  get diagnostics v_count = row_count;
  if v_count = 0 then
    raise exception 'There are no graded results waiting to be published' using errcode = 'P0001';
  end if;

  for r in
    select s.user_id from public.assessment_results ar
    join public.students s on s.id = ar.student_id
    where ar.publication_id = v_pub and s.user_id is not null
  loop
    perform private.notify(r.user_id, a.school_id, 'grade', 'Grade published: ' || a.title, null, '/grades',
      jsonb_build_object('assignment_id', a.id));
  end loop;
  return jsonb_build_object('publication_id', v_pub, 'published', v_count);
end;
$$;

create function public.unpublish_assignment_results(p_assignment_id uuid)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  a public.assignments%rowtype;
  v_count integer;
begin
  select * into a from public.assignments where id = p_assignment_id;
  if not found or not private.manages_class_subject(a.class_subject_id) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  update public.assessment_results
     set is_published = false, published_at = null, publication_id = null
   where assignment_id = a.id and is_published;
  get diagnostics v_count = row_count;
  update public.grade_publications set revoked_at = now(), revoked_by = (select auth.uid())
   where assignment_id = a.id and revoked_at is null;
  return v_count;
end;
$$;

create function public.publish_term_grades(p_class_subject_id uuid, p_term_id uuid, p_grades jsonb, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  cs public.class_subjects%rowtype;
  v_pub uuid;
  v_ver integer;
  v_count integer;
  v_subject text;
  r record;
begin
  select * into cs from public.class_subjects where id = p_class_subject_id;
  if not found or not private.manages_class_subject(cs.id) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_term_id is not null and not exists (select 1 from public.academic_terms t where t.id = p_term_id and t.school_id = cs.school_id) then
    raise exception 'Term not found' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_grades) <> 'array' or jsonb_array_length(p_grades) = 0 then
    raise exception 'No grades supplied' using errcode = 'P0001';
  end if;

  select coalesce(max(version), 0) + 1 into v_ver from public.grade_publications
   where class_subject_id = cs.id and kind = 'term' and term_id is not distinct from p_term_id;
  update public.grade_publications set revoked_at = now(), revoked_by = (select auth.uid())
   where class_subject_id = cs.id and kind = 'term' and term_id is not distinct from p_term_id and revoked_at is null;

  insert into public.grade_publications (school_id, class_subject_id, term_id, kind, version, config_snapshot, note, published_by)
  values (cs.school_id, cs.id, p_term_id, 'term', v_ver, private.grading_config_snapshot(cs.id), left(p_note, 500), (select auth.uid()))
  returning id into v_pub;

  insert into public.term_grades (school_id, publication_id, class_subject_id, term_id, student_id, percentage, letter, gpa_points, breakdown)
  select cs.school_id, v_pub, cs.id, p_term_id, (e ->> 'student_id')::uuid,
         nullif(e ->> 'percentage', '')::numeric, nullif(e ->> 'letter', ''), nullif(e ->> 'gpa_points', '')::numeric,
         coalesce(e -> 'breakdown', '[]'::jsonb)
  from jsonb_array_elements(p_grades) e
  where exists (
    select 1 from public.class_enrollments ce
    where ce.class_id = cs.class_id and ce.student_id = (e ->> 'student_id')::uuid
  );
  get diagnostics v_count = row_count;
  if v_count = 0 then raise exception 'None of the supplied students are enrolled in this class' using errcode = 'P0001'; end if;

  select s.name into v_subject from public.subjects s where s.id = cs.subject_id;
  for r in
    select st.user_id from public.term_grades tg join public.students st on st.id = tg.student_id
    where tg.publication_id = v_pub and st.user_id is not null
  loop
    perform private.notify(r.user_id, cs.school_id, 'grade', 'Term grade published: ' || coalesce(v_subject, 'subject'), null, '/grades',
      jsonb_build_object('class_subject_id', cs.id));
  end loop;
  return jsonb_build_object('publication_id', v_pub, 'version', v_ver, 'students', v_count);
end;
$$;

create function public.correct_grade(
  p_result_id uuid, p_score numeric, p_status public.result_status, p_is_late boolean, p_reason text
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_res public.assessment_results%rowtype;
  v_cs uuid;
  v_title text;
  v_user uuid;
begin
  if p_reason is null or char_length(btrim(p_reason)) < 3 then
    raise exception 'A reason is required for grade corrections' using errcode = 'P0001';
  end if;
  select * into v_res from public.assessment_results where id = p_result_id;
  if not found then raise exception 'Result not found' using errcode = 'P0001'; end if;
  select a.class_subject_id, a.title into v_cs, v_title from public.assignments a where a.id = v_res.assignment_id;
  if not private.manages_class_subject(v_cs) then raise exception 'Not authorized' using errcode = '42501'; end if;

  perform set_config('gradepilot.correction_reason', btrim(p_reason), true);
  update public.assessment_results
     set score = p_score, status = p_status, is_late = p_is_late
   where id = p_result_id;
  perform set_config('gradepilot.correction_reason', '', true);

  if v_res.is_published then
    select s.user_id into v_user from public.students s where s.id = v_res.student_id;
    perform private.notify(v_user, v_res.school_id, 'grade', 'Grade corrected: ' || v_title, left(btrim(p_reason), 200), '/grades',
      jsonb_build_object('result_id', p_result_id));
  end if;
end;
$$;

create function public.student_set_progress(p_assignment_id uuid, p_progress text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  a public.assignments%rowtype;
  v_student uuid;
begin
  if not private.is_active_user() then raise exception 'Not authorized' using errcode = '42501'; end if;
  if p_progress not in ('not_started', 'in_progress', 'submitted', 'completed') then
    raise exception 'Invalid progress value' using errcode = 'P0001';
  end if;
  select * into a from public.assignments where id = p_assignment_id and status = 'published';
  if not found then raise exception 'Assignment not found' using errcode = 'P0001'; end if;
  if p_progress = 'submitted' and not a.allow_submissions then
    raise exception 'Submissions are not enabled for this assignment' using errcode = 'P0001';
  end if;

  select st.id into v_student
    from public.students st
    join public.class_enrollments ce on ce.student_id = st.id and ce.status = 'active'
    join public.class_subjects cs on cs.class_id = ce.class_id
   where st.user_id = v_uid and st.school_id = a.school_id and cs.id = a.class_subject_id
   limit 1;
  if v_student is null then raise exception 'Not authorized' using errcode = '42501'; end if;

  insert into public.assessment_results (school_id, assignment_id, student_id, progress, submitted_at)
  values (a.school_id, a.id, v_student, p_progress, case when p_progress = 'submitted' then now() end)
  on conflict (assignment_id, student_id) do update
    set progress = excluded.progress,
        submitted_at = case when excluded.progress = 'submitted' then now() else public.assessment_results.submitted_at end;
end;
$$;

create function public.send_announcement(p_school_id uuid, p_class_id uuid, p_title text, p_body text)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_count integer := 0;
  r record;
begin
  if p_title is null or char_length(btrim(p_title)) = 0 then raise exception 'Title is required' using errcode = 'P0001'; end if;
  if p_class_id is null then
    if not private.has_school_role(p_school_id, 'school_admin') then raise exception 'Not authorized' using errcode = '42501'; end if;
    for r in select m.user_id from public.school_memberships m where m.school_id = p_school_id and m.status = 'active' and m.user_id <> v_uid group by m.user_id loop
      perform private.notify(r.user_id, p_school_id, 'announcement', p_title, p_body, '/notifications');
      v_count := v_count + 1;
    end loop;
  else
    if not exists (select 1 from public.classes c where c.id = p_class_id and c.school_id = p_school_id)
       or not private.staff_can_access_class(p_class_id) then
      raise exception 'Not authorized' using errcode = '42501';
    end if;
    for r in
      select distinct s.user_id from public.class_enrollments ce join public.students s on s.id = ce.student_id
       where ce.class_id = p_class_id and ce.status = 'active' and s.user_id is not null
    loop
      perform private.notify(r.user_id, p_school_id, 'announcement', p_title, p_body, '/notifications');
      v_count := v_count + 1;
    end loop;
  end if;
  perform private.audit(p_school_id, 'announcement.sent', 'class', p_class_id::text, jsonb_build_object('recipients', v_count));
  return v_count;
end;
$$;

------------------------------------------------------------------------------------------------
-- Platform administration (explicit, narrow capabilities — no academic data)
------------------------------------------------------------------------------------------------
create function public.platform_overview()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_platform_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  return jsonb_build_object(
    'schools', (select count(*) from public.schools),
    'active_schools', (select count(*) from public.schools where status = 'active'),
    'users', (select count(*) from public.profiles),
    'verified_users', (select count(*) from public.profiles where email_verified_at is not null),
    'school_admins', (select count(distinct user_id) from public.school_memberships where role = 'school_admin'),
    'teachers', (select count(distinct user_id) from public.school_memberships where role = 'teacher'),
    'students', (select count(*) from public.students)
  );
end;
$$;

create function public.platform_add_school_admin(p_school_id uuid, p_email text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid;
begin
  if not private.is_platform_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  select id into v_user from public.profiles
   where lower(email) = lower(btrim(p_email)) and email_verified_at is not null and status = 'active';
  if v_user is null then raise exception 'No verified, active user has that email address' using errcode = 'P0001'; end if;
  insert into public.school_memberships (school_id, user_id, role) values (p_school_id, v_user, 'school_admin')
  on conflict (school_id, user_id, role) do update set status = 'active';
end;
$$;

------------------------------------------------------------------------------------------------
-- Operations: rate limiting and scheduled dispatch (service role only)
------------------------------------------------------------------------------------------------
create function public.check_rate_limit(p_key text, p_limit integer, p_window_seconds integer)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_window timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_hits integer;
begin
  insert into public.rate_limits (bucket_key, window_start, hits) values (p_key, v_window, 1)
  on conflict (bucket_key, window_start) do update set hits = public.rate_limits.hits + 1
  returning hits into v_hits;
  if random() < 0.02 then delete from public.rate_limits where window_start < now() - interval '1 day'; end if;
  return v_hits <= p_limit;
end;
$$;

create function public.dispatch_due_reminders()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  r record;
  v_count integer := 0;
begin
  for r in
    select pr.id, pr.user_id, pr.school_id, e.title, e.starts_at
      from public.planner_reminders pr join public.planner_events e on e.id = pr.event_id
     where pr.sent_at is null and pr.remind_at <= now()
     for update of pr skip locked
  loop
    perform private.notify(r.user_id, r.school_id, 'reminder', 'Reminder: ' || r.title,
      'Starts ' || to_char(r.starts_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC', '/planner');
    update public.planner_reminders set sent_at = now() where id = r.id;
    v_count := v_count + 1;
  end loop;

  -- Deadline nudges: published work due within 24h, once per student per assignment.
  for r in
    select a.id as assignment_id, a.school_id, a.title, a.due_at, s.user_id
      from public.assignments a
      join public.class_subjects cs on cs.id = a.class_subject_id
      join public.class_enrollments ce on ce.class_id = cs.class_id and ce.status = 'active'
      join public.students s on s.id = ce.student_id and s.user_id is not null
     where a.status = 'published' and a.due_at is not null
       and a.due_at > now() and a.due_at <= now() + interval '24 hours'
       and not exists (
         select 1 from public.notifications n
          where n.user_id = s.user_id and n.type = 'deadline' and n.metadata ->> 'assignment_id' = a.id::text
       )
  loop
    perform private.notify(r.user_id, r.school_id, 'deadline', 'Due soon: ' || r.title,
      'Due ' || to_char(r.due_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC', '/assignments',
      jsonb_build_object('assignment_id', r.assignment_id));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

------------------------------------------------------------------------------------------------
-- Analytics (SECURITY INVOKER: callers only aggregate rows RLS already lets them read)
------------------------------------------------------------------------------------------------
create function public.analytics_grade_distribution(p_school_id uuid, p_class_subject_id uuid default null, p_term_id uuid default null)
returns table (bucket text, results bigint)
language sql stable security invoker set search_path = ''
as $$
  with pct as (
    select r.score / a.max_points * 100 as p
      from public.assessment_results r
      join public.assignments a on a.id = r.assignment_id
     where r.school_id = p_school_id and r.status = 'graded' and r.score is not null
       and (p_class_subject_id is null or a.class_subject_id = p_class_subject_id)
       and (p_term_id is null or a.term_id = p_term_id)
  )
  select b.label, count(pct.p)
    from (values ('0–49', 0, 50, 1), ('50–59', 50, 60, 2), ('60–69', 60, 70, 3), ('70–79', 70, 80, 4), ('80–89', 80, 90, 5), ('90–100+', 90, 100000, 6)) as b(label, lo, hi, ord)
    left join pct on pct.p >= b.lo and pct.p < b.hi
   group by b.label, b.ord
   order by b.ord;
$$;

create function public.analytics_subject_averages(p_school_id uuid, p_term_id uuid default null, p_class_id uuid default null)
returns table (class_subject_id uuid, class_id uuid, class_name text, subject_id uuid, subject_name text, avg_percent numeric, graded_results bigint)
language sql stable security invoker set search_path = ''
as $$
  select cs.id, c.id, c.name, s.id, s.name,
         round(avg(r.score / a.max_points * 100), 2), count(r.id)
    from public.class_subjects cs
    join public.classes c on c.id = cs.class_id
    join public.subjects s on s.id = cs.subject_id
    left join public.assignments a on a.class_subject_id = cs.id and (p_term_id is null or a.term_id = p_term_id)
    left join public.assessment_results r on r.assignment_id = a.id and r.status = 'graded' and r.score is not null
   where cs.school_id = p_school_id and (p_class_id is null or c.id = p_class_id)
   group by cs.id, c.id, c.name, s.id, s.name
   order by s.name, c.name;
$$;

create function public.analytics_attendance_by_week(p_school_id uuid, p_class_id uuid, p_from date, p_to date)
returns table (week_start date, present bigint, absent bigint, late bigint, excused bigint)
language sql stable security invoker set search_path = ''
as $$
  select date_trunc('week', ar.attendance_date)::date,
         count(*) filter (where ar.status = 'present'), count(*) filter (where ar.status = 'absent'),
         count(*) filter (where ar.status = 'late'), count(*) filter (where ar.status = 'excused')
    from public.attendance_records ar
   where ar.school_id = p_school_id and (p_class_id is null or ar.class_id = p_class_id)
     and ar.attendance_date between p_from and p_to
   group by 1 order by 1;
$$;

create function public.analytics_assignment_stats(p_class_subject_id uuid)
returns table (assignment_id uuid, title text, due_at timestamptz, avg_percent numeric, graded bigint, missing bigint, enrolled bigint)
language sql stable security invoker set search_path = ''
as $$
  select a.id, a.title, a.due_at,
         round(avg(r.score / a.max_points * 100) filter (where r.status = 'graded'), 2),
         count(r.id) filter (where r.status = 'graded'),
         count(r.id) filter (where r.status = 'missing'),
         (select count(*) from public.class_enrollments ce join public.class_subjects cs on cs.class_id = ce.class_id
           where cs.id = p_class_subject_id and ce.status = 'active')
    from public.assignments a
    left join public.assessment_results r on r.assignment_id = a.id
   where a.class_subject_id = p_class_subject_id and a.status <> 'archived'
   group by a.id
   order by a.due_at nulls last, a.created_at;
$$;
