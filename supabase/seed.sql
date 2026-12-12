-- ════════════════════════════════════════════════════════════════════════════════════════════
-- GradePilot DEVELOPMENT SEED — local `supabase db reset` only.
-- Creates fake users with a known password. NEVER run against a production project.
-- The guard below aborts if any non-test users already exist.
-- ════════════════════════════════════════════════════════════════════════════════════════════
do $seed$
declare
  v_pw text := crypt('GradePilot-Dev-1!', gen_salt('bf'));
  v_admin uuid := '00000000-0000-4000-8000-000000000001';
  v_teacher uuid := '00000000-0000-4000-8000-000000000002';
  v_s1 uuid := '00000000-0000-4000-8000-000000000003';
  v_s2 uuid := '00000000-0000-4000-8000-000000000004';
  v_root uuid := '00000000-0000-4000-8000-000000000009';
  v_school uuid; v_year uuid; v_term uuid; v_class uuid; v_math uuid; v_eng uuid; v_cs uuid; v_cat uuid;
  v_stu1 uuid; v_stu2 uuid; v_stu3 uuid; v_a1 uuid; v_a2 uuid; v_tok text;
  r record;
begin
  if exists (select 1 from auth.users where email not like '%@gradepilot.test') then
    raise exception 'Refusing to seed: real (non @gradepilot.test) users exist. This seed is for local development only.';
  end if;

  for r in select * from (values
    (v_admin, 'admin@gradepilot.test', 'Avery Admin', 'school_admin'),
    (v_teacher, 'teacher@gradepilot.test', 'Taylor Teacher', 'teacher'),
    (v_s1, 'student1@gradepilot.test', 'Sam Student', 'student'),
    (v_s2, 'student2@gradepilot.test', 'Sky Student', 'student'),
    (v_root, 'root@gradepilot.test', 'Platform Root', 'teacher')
  ) as t(id, email, name, intent) loop
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                            created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new)
    values ('00000000-0000-0000-0000-000000000000', r.id, 'authenticated', 'authenticated', r.email, v_pw, now(),
            '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', r.name, 'signup_intent', r.intent),
            now(), now(), '', '', '', '')
    on conflict (id) do nothing;
    insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), r.id, jsonb_build_object('sub', r.id::text, 'email', r.email, 'email_verified', true), 'email', r.id::text, now(), now(), now())
    on conflict do nothing;
  end loop;

  update public.profiles set onboarding_completed_at = now() where id in (v_admin, v_teacher, v_s1, v_s2, v_root);
  update public.profiles set is_platform_admin = true where id = v_root;

  -- Act as the admin so create_school() sees auth.uid().
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  v_school := public.create_school('Demo Academy', 'school', 'America/New_York', 'office@demo.gradepilot.test', 'US', '2026/27', '2026-09-01', '2027-06-30');
  select id into v_year from public.academic_years where school_id = v_school;
  select id into v_term from public.academic_terms where academic_year_id = v_year and name = 'Term 1';

  -- Staff & students (memberships are inserted directly because this runs as the database owner).
  insert into public.school_memberships (school_id, user_id, role) values (v_school, v_teacher, 'teacher');
  insert into public.subjects (school_id, name, code, color) values (v_school, 'Mathematics', 'MATH', '#4f46e5') returning id into v_math;
  insert into public.subjects (school_id, name, code, color) values (v_school, 'English', 'ENG', '#0ea5e9') returning id into v_eng;
  insert into public.classes (school_id, academic_year_id, name, grade_level, homeroom_teacher_id) values (v_school, v_year, '7A', '7', v_teacher) returning id into v_class;
  v_cs := public.assign_subject_to_class(v_class, v_math, v_teacher);
  perform public.assign_subject_to_class(v_class, v_eng, v_teacher);

  insert into public.students (school_id, user_id, full_name, student_number, email, created_by) values (v_school, v_s1, 'Sam Student', 'DEMO-001', 'student1@gradepilot.test', v_admin) returning id into v_stu1;
  insert into public.students (school_id, user_id, full_name, student_number, email, created_by) values (v_school, v_s2, 'Sky Student', 'DEMO-002', 'student2@gradepilot.test', v_admin) returning id into v_stu2;
  insert into public.students (school_id, full_name, student_number, created_by) values (v_school, 'Riley Roster', 'DEMO-003', v_admin) returning id into v_stu3;
  insert into public.school_memberships (school_id, user_id, role) values (v_school, v_s1, 'student'), (v_school, v_s2, 'student');
  insert into public.class_enrollments (school_id, class_id, student_id, created_by) select v_school, v_class, id, v_admin from public.students where school_id = v_school;

  select id into v_cat from public.grading_categories where class_subject_id = v_cs and name = 'Homework';
  insert into public.assignments (school_id, class_subject_id, term_id, category_id, title, description, due_at, max_points, status, created_by)
  values (v_school, v_cs, v_term, v_cat, 'Fractions worksheet', 'Complete questions 1–20.', now() - interval '3 days', 20, 'published', v_teacher) returning id into v_a1;
  insert into public.assignments (school_id, class_subject_id, term_id, category_id, title, due_at, max_points, status, created_by)
  values (v_school, v_cs, v_term, v_cat, 'Decimals practice', now() + interval '4 days', 30, 'published', v_teacher) returning id into v_a2;
  insert into public.assessment_results (school_id, assignment_id, student_id, score, status) values
    (v_school, v_a1, v_stu1, 18, 'graded'), (v_school, v_a1, v_stu2, 14, 'graded'), (v_school, v_a1, v_stu3, null, 'missing');
  perform set_config('request.jwt.claims', json_build_object('sub', v_teacher, 'role', 'authenticated')::text, true);
  perform public.publish_assignment_results(v_a1);

  insert into public.attendance_records (school_id, class_id, student_id, attendance_date, status, recorded_by)
  select v_school, v_class, s.id, d::date, (case when extract(day from d)::int % 7 = 0 then 'absent' else 'present' end)::public.attendance_status, v_teacher
  from public.students s, generate_series(current_date - 10, current_date - 1, interval '1 day') d where extract(isodow from d) < 6;

  insert into public.planner_events (school_id, created_by, title, description, starts_at, ends_at, category, visibility, class_id)
  values (v_school, v_teacher, 'Unit test: Fractions', 'Chapters 3–5', now() + interval '9 days', now() + interval '9 days 1 hour', 'exam', 'class', v_class);
end
$seed$;
