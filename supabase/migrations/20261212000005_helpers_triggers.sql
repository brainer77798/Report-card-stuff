-- GradePilot • 0005 authorization helpers and triggers.
-- All helpers are SECURITY DEFINER with an empty search_path, live in the non-exposed `private`
-- schema, and read only the caller's own identity via auth.uid(). They exist so RLS policies can
-- consult membership tables without recursive policy evaluation.

------------------------------------------------------------------------------------------------
-- Identity helpers
------------------------------------------------------------------------------------------------
create function private.is_active_user()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.status = 'active' and p.email_verified_at is not null
  );
$$;

create function private.is_platform_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.is_platform_admin
      and p.status = 'active' and p.email_verified_at is not null
  );
$$;

create function private.has_school_role(p_school uuid, p_role public.school_role)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.school_memberships m
    join public.profiles p on p.id = m.user_id
    where m.school_id = p_school and m.user_id = (select auth.uid()) and m.role = p_role
      and m.status = 'active' and p.status = 'active' and p.email_verified_at is not null
  );
$$;

create function private.is_school_member(p_school uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.school_memberships m
    join public.profiles p on p.id = m.user_id
    where m.school_id = p_school and m.user_id = (select auth.uid())
      and m.status = 'active' and p.status = 'active' and p.email_verified_at is not null
  );
$$;

create function private.is_school_staff(p_school uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.school_memberships m
    join public.profiles p on p.id = m.user_id
    where m.school_id = p_school and m.user_id = (select auth.uid()) and m.role in ('school_admin', 'teacher')
      and m.status = 'active' and p.status = 'active' and p.email_verified_at is not null
  );
$$;

------------------------------------------------------------------------------------------------
-- Academic scope helpers
------------------------------------------------------------------------------------------------
create function private.manages_class_subject(p_cs uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.class_subjects cs
    where cs.id = p_cs and (
      private.has_school_role(cs.school_id, 'school_admin')
      or (private.has_school_role(cs.school_id, 'teacher') and exists (
        select 1 from public.teacher_assignments ta
        where ta.class_subject_id = cs.id and ta.teacher_id = (select auth.uid())
      ))
    )
  );
$$;

create function private.staff_can_access_class(p_class uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.classes c
    where c.id = p_class and (
      private.has_school_role(c.school_id, 'school_admin')
      or (private.has_school_role(c.school_id, 'teacher') and (
        c.homeroom_teacher_id = (select auth.uid())
        or exists (
          select 1 from public.class_subjects cs
          join public.teacher_assignments ta on ta.class_subject_id = cs.id
          where cs.class_id = c.id and ta.teacher_id = (select auth.uid())
        )
      ))
    )
  );
$$;

create function private.is_own_student(p_student uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select private.is_active_user() and exists (
    select 1 from public.students s where s.id = p_student and s.user_id = (select auth.uid())
  );
$$;

create function private.student_in_class(p_class uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select private.is_active_user() and exists (
    select 1 from public.class_enrollments ce
    join public.students s on s.id = ce.student_id
    where ce.class_id = p_class and ce.status = 'active' and s.user_id = (select auth.uid())
  );
$$;

create function private.student_in_class_subject(p_cs uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.class_subjects cs where cs.id = p_cs and private.student_in_class(cs.class_id));
$$;

create function private.staff_can_access_student(p_student uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.students s
    where s.id = p_student and (
      private.has_school_role(s.school_id, 'school_admin')
      or (private.has_school_role(s.school_id, 'teacher') and (
        s.created_by = (select auth.uid())
        or exists (
          select 1 from public.class_enrollments ce
          where ce.student_id = s.id and private.staff_can_access_class(ce.class_id)
        )
      ))
    )
  );
$$;

create function private.can_view_profile(p_target uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select private.is_active_user() and (
    p_target = (select auth.uid())
    or private.is_platform_admin()
    or exists (
      select 1
      from public.school_memberships me
      join public.school_memberships them on them.school_id = me.school_id
      where me.user_id = (select auth.uid()) and me.status = 'active'
        and them.user_id = p_target and them.status = 'active'
        and (me.role in ('school_admin', 'teacher') or them.role in ('school_admin', 'teacher'))
    )
  );
$$;

-- Events: may the caller see a planner event with these attributes?
create function private.can_view_event(p_created_by uuid, p_visibility public.event_visibility, p_class uuid, p_school uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select private.is_active_user() and (
    p_created_by = (select auth.uid())
    or (p_visibility = 'school' and private.is_school_member(p_school))
    or (p_visibility = 'class' and p_class is not null
        and (private.staff_can_access_class(p_class) or private.student_in_class(p_class)))
  );
$$;

create function private.manages_assignment(p_assignment uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.assignments a
    where a.id = p_assignment and private.manages_class_subject(a.class_subject_id)
  );
$$;

create function private.assignment_published(p_assignment uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.assignments a where a.id = p_assignment and a.status = 'published');
$$;

create function private.publication_active(p_publication uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.grade_publications gp where gp.id = p_publication and gp.revoked_at is null);
$$;

create function private.is_enrolled(p_class uuid, p_student uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.class_enrollments ce
    where ce.class_id = p_class and ce.student_id = p_student and ce.status = 'active'
  );
$$;

------------------------------------------------------------------------------------------------
-- Audit + notification primitives (not callable from the Data API: `private` is not exposed)
------------------------------------------------------------------------------------------------
create function private.audit(p_school uuid, p_action text, p_entity_type text, p_entity_id text, p_meta jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = ''
as $$
  insert into public.audit_logs (school_id, actor_id, action, entity_type, entity_id, metadata)
  values (p_school, (select auth.uid()), p_action, p_entity_type, p_entity_id, coalesce(p_meta, '{}'::jsonb));
$$;

create function private.notify(
  p_user uuid, p_school uuid, p_type public.notification_type,
  p_title text, p_body text, p_link text, p_meta jsonb default '{}'::jsonb
)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_ok boolean;
begin
  if p_user is null then return; end if;
  select case p_type
           when 'assignment' then np.assignments when 'deadline' then np.deadlines when 'grade' then np.grades
           when 'feedback' then np.feedback when 'attendance' then np.attendance when 'reminder' then np.reminders
           when 'announcement' then np.announcements else true end
    into v_ok from public.notification_preferences np where np.user_id = p_user;
  if coalesce(v_ok, true) then
    insert into public.notifications (user_id, school_id, type, title, body, link, metadata)
    values (p_user, p_school, p_type, left(p_title, 200), left(p_body, 1000), p_link, coalesce(p_meta, '{}'::jsonb));
  end if;
end;
$$;

create function private.audit_row()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_row jsonb := to_jsonb(coalesce(new, old));
  v_school uuid;
begin
  v_school := case tg_table_name when 'schools' then (v_row ->> 'id')::uuid else (v_row ->> 'school_id')::uuid end;
  perform private.audit(
    v_school, tg_table_name || '.' || lower(tg_op), tg_table_name, v_row ->> 'id',
    case tg_op
      when 'UPDATE' then jsonb_build_object('before', to_jsonb(old) - 'token', 'after', to_jsonb(new) - 'token')
      else jsonb_build_object('row', v_row - 'token') end
  );
  return coalesce(new, old);
end;
$$;

create trigger audit_schools after update on public.schools for each row execute function private.audit_row();
create trigger audit_memberships after insert or update or delete on public.school_memberships for each row execute function private.audit_row();
create trigger audit_invitations after insert or update on public.school_invitations for each row execute function private.audit_row();
create trigger audit_publications after insert or update on public.grade_publications for each row execute function private.audit_row();

------------------------------------------------------------------------------------------------
-- auth.users → profiles synchronisation
------------------------------------------------------------------------------------------------
create function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_intent text := coalesce(new.raw_user_meta_data ->> 'signup_intent', 'teacher');
begin
  -- raw_user_meta_data is user-controlled. We only accept three harmless intent labels and clamp the name.
  if v_intent not in ('teacher', 'student', 'school_admin') then v_intent := 'teacher'; end if;
  insert into public.profiles (id, email, full_name, signup_intent, email_verified_at)
  values (new.id, coalesce(new.email, ''), left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120), v_intent, new.email_confirmed_at);
  insert into public.notification_preferences (user_id) values (new.id);
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users for each row execute function private.handle_new_user();

create function private.sync_auth_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  update public.profiles
     set email = coalesce(new.email, email),
         email_verified_at = coalesce(email_verified_at, new.email_confirmed_at)
   where id = new.id;
  return new;
end;
$$;
create trigger on_auth_user_updated after update of email, email_confirmed_at on auth.users
  for each row execute function private.sync_auth_user();

-- Defence in depth on top of column-level grants: API roles may never touch privileged profile columns.
create function private.guard_profile_update()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if new.id is distinct from old.id
       or new.email is distinct from old.email
       or new.is_platform_admin is distinct from old.is_platform_admin
       or new.status is distinct from old.status
       or new.email_verified_at is distinct from old.email_verified_at
       or new.signup_intent is distinct from old.signup_intent then
      raise exception 'These profile fields can only be changed by the system' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
create trigger guard_profile_update before update on public.profiles for each row execute function private.guard_profile_update();

------------------------------------------------------------------------------------------------
-- Membership safety
------------------------------------------------------------------------------------------------
create function private.guard_membership_change()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if old.role = 'school_admin' and old.status = 'active'
     and (tg_op = 'DELETE' or new.role <> 'school_admin' or new.status <> 'active')
     and exists (select 1 from public.schools s where s.id = old.school_id)
     and not exists (
       select 1 from public.school_memberships m
       where m.school_id = old.school_id and m.role = 'school_admin' and m.status = 'active' and m.id <> old.id
     ) then
    raise exception 'A school must keep at least one active administrator' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger guard_membership_change before update or delete on public.school_memberships
  for each row execute function private.guard_membership_change();

create function private.guard_teacher_assignment()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.school_memberships m
    where m.school_id = new.school_id and m.user_id = new.teacher_id and m.role = 'teacher' and m.status = 'active'
  ) then
    raise exception 'Only an active teacher of this school can be assigned' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger guard_teacher_assignment before insert or update on public.teacher_assignments
  for each row execute function private.guard_teacher_assignment();

------------------------------------------------------------------------------------------------
-- Grading integrity: validation, history, corrections, config versioning
------------------------------------------------------------------------------------------------
create function private.guard_assignment()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.category_id is not null and not exists (
    select 1 from public.grading_categories gc where gc.id = new.category_id and gc.class_subject_id = new.class_subject_id
  ) then
    raise exception 'Category does not belong to this class subject' using errcode = 'P0001';
  end if;
  if new.status = 'published' and new.published_at is null then new.published_at := now(); end if;
  if tg_op = 'UPDATE' and new.max_points <> old.max_points and exists (
    select 1 from public.assessment_results r where r.assignment_id = new.id and r.is_published
  ) then
    raise exception 'Maximum points cannot change after grades were published; unpublish first' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger guard_assignment before insert or update on public.assignments for each row execute function private.guard_assignment();

create function private.guard_assessment_result()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_max numeric;
  v_extra boolean;
  v_limit numeric;
  v_reason text := coalesce(current_setting('gradepilot.correction_reason', true), '');
begin
  select a.max_points, a.allow_extra_credit into v_max, v_extra from public.assignments a where a.id = new.assignment_id;
  v_limit := case when v_extra then v_max * 3 else v_max end;
  if new.score is not null and new.score > v_limit then
    raise exception 'Score % exceeds the maximum of %', new.score, v_max using errcode = 'P0001';
  end if;

  if tg_op = 'UPDATE' and old.is_published and new.is_published
     and (new.score is distinct from old.score or new.status is distinct from old.status or new.is_late is distinct from old.is_late)
     and v_reason = '' then
    raise exception 'Published grades can only be changed through a documented correction' using errcode = 'P0001';
  end if;

  if tg_op = 'INSERT' or new.score is distinct from old.score or new.status is distinct from old.status then
    if new.status = 'graded' then
      new.graded_by := coalesce((select auth.uid()), new.graded_by);
      new.graded_at := now();
    end if;
  end if;
  return new;
end;
$$;
create trigger guard_assessment_result before insert or update on public.assessment_results
  for each row execute function private.guard_assessment_result();

create function private.log_grade_change()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_reason text := nullif(current_setting('gradepilot.correction_reason', true), '');
  v_type text;
begin
  if tg_op = 'INSERT' then
    if new.status = 'pending' and new.score is null then return new; end if; -- progress-only row
    v_type := 'created';
  else
    if new.is_published and not old.is_published then v_type := 'published';
    elsif not new.is_published and old.is_published then v_type := 'unpublished';
    elsif new.score is distinct from old.score or new.status is distinct from old.status or new.is_late is distinct from old.is_late then
      v_type := case when old.is_published then 'correction' else 'updated' end;
    else return new; end if;
  end if;

  insert into public.grade_history (school_id, result_id, assignment_id, student_id, change_type,
    old_score, new_score, old_status, new_status, old_is_late, new_is_late, reason, changed_by)
  values (new.school_id, new.id, new.assignment_id, new.student_id, v_type,
    case when tg_op = 'UPDATE' then old.score end, new.score,
    case when tg_op = 'UPDATE' then old.status end, new.status,
    case when tg_op = 'UPDATE' then old.is_late end, new.is_late,
    v_reason, (select auth.uid()));
  return new;
end;
$$;
create trigger log_grade_change after insert or update on public.assessment_results
  for each row execute function private.log_grade_change();

create function private.bump_config_from_categories()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  update public.class_subjects set grading_config_version = grading_config_version + 1
   where id = coalesce(new.class_subject_id, old.class_subject_id);
  return coalesce(new, old);
end;
$$;
create trigger bump_config_categories after insert or update of weight, name, drop_lowest or delete on public.grading_categories
  for each row execute function private.bump_config_from_categories();

create function private.bump_config_on_class_subject()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if (new.calc_method, new.rounding_mode, new.rounding_precision, new.grading_scale_id)
     is distinct from (old.calc_method, old.rounding_mode, old.rounding_precision, old.grading_scale_id) then
    new.grading_config_version := old.grading_config_version + 1;
  end if;
  return new;
end;
$$;
create trigger bump_config_class_subject before update on public.class_subjects
  for each row execute function private.bump_config_on_class_subject();

-- Frozen configuration stored beside every publication.
create function private.grading_config_snapshot(p_cs uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'calc_version', cs.grading_config_version,
    'calc_method', cs.calc_method,
    'rounding_mode', cs.rounding_mode,
    'rounding_precision', cs.rounding_precision,
    'captured_at', now(),
    'scale', coalesce((
      select jsonb_agg(jsonb_build_object('label', l.label, 'min_percent', l.min_percent, 'gpa_points', l.gpa_points, 'is_passing', l.is_passing) order by l.min_percent desc)
      from public.grading_scale_levels l
      where l.scale_id = coalesce(cs.grading_scale_id, (select s.default_grading_scale_id from public.schools s where s.id = cs.school_id))
    ), '[]'::jsonb),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'weight', c.weight, 'drop_lowest', c.drop_lowest) order by c.sort_order, c.name)
      from public.grading_categories c where c.class_subject_id = cs.id
    ), '[]'::jsonb)
  )
  from public.class_subjects cs where cs.id = p_cs;
$$;

------------------------------------------------------------------------------------------------
-- Notification triggers
------------------------------------------------------------------------------------------------
create function private.notify_assignment_published()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  r record;
begin
  if new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published') then
    for r in
      select s.user_id
      from public.class_subjects cs
      join public.class_enrollments ce on ce.class_id = cs.class_id and ce.status = 'active'
      join public.students s on s.id = ce.student_id
      where cs.id = new.class_subject_id and s.user_id is not null
    loop
      perform private.notify(r.user_id, new.school_id, 'assignment',
        case when new.kind = 'assessment' then 'New assessment: ' else 'New assignment: ' end || new.title,
        case when new.due_at is not null then 'Due ' || to_char(new.due_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC' end,
        '/assignments', jsonb_build_object('assignment_id', new.id));
    end loop;
  end if;
  return new;
end;
$$;
create trigger notify_assignment_published after insert or update of status on public.assignments
  for each row execute function private.notify_assignment_published();

create function private.notify_attendance()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid;
begin
  if new.status in ('absent', 'late') and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    select s.user_id into v_user from public.students s where s.id = new.student_id;
    perform private.notify(v_user, new.school_id, 'attendance',
      'Marked ' || new.status || ' on ' || to_char(new.attendance_date, 'YYYY-MM-DD'), new.note, '/attendance',
      jsonb_build_object('attendance_id', new.id));
  end if;
  return new;
end;
$$;
create trigger notify_attendance after insert or update of status on public.attendance_records
  for each row execute function private.notify_attendance();

create function private.notify_feedback()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid;
  v_title text;
begin
  if new.visible_to_student then
    select s.user_id, a.title into v_user, v_title
      from public.assessment_results r
      join public.students s on s.id = r.student_id
      join public.assignments a on a.id = r.assignment_id
     where r.id = new.result_id and r.is_published;
    perform private.notify(v_user, new.school_id, 'feedback', 'New feedback on ' || coalesce(v_title, 'an assignment'), left(new.body, 200), '/grades', jsonb_build_object('result_id', new.result_id));
  end if;
  return new;
end;
$$;
create trigger notify_feedback after insert on public.grade_comments
  for each row execute function private.notify_feedback();
