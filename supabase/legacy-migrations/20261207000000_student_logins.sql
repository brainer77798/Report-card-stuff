-- Apex Grade Studio: student logins. A teacher creates a login for a student on the class roster; the student signs in
-- with the login ID and password and sees only their own report card, read-only.
--
-- What this file enforces in the database itself (not only in the app):
--   1. A student login is an auth account with app_metadata.account_type = 'student_login'. It gets no workspace row.
--   2. student_logins links one login to ONE roster student of ONE teacher. A teacher can read their own links (the login
--      ID only, never a password). Nobody writes the table from the browser: the student-logins Edge Function writes it
--      with the service-role key, after checking that the roster student belongs to the calling teacher.
--   3. student_portal() returns the signed-in student's own record and the class header, and nothing about other students
--      or the teacher's other data. Students have no access to the workspaces table at all.
--   4. Deleting the teacher deletes their links (cascade); the delete-account function also deletes the student
--      accounts themselves, which the database cannot do on its own.
--
-- Run with:  npm run setup:cloud   (see SUPABASE_SETUP.md), or paste into the SQL Editor. Safe to run again.

-- ---------------------------------------------------------------------------------------------------------------
-- Links between a student login and a roster student
-- ---------------------------------------------------------------------------------------------------------------

create table if not exists public.student_logins (
  student_user_id uuid primary key references auth.users (id) on delete cascade,
  teacher_id      uuid not null references auth.users (id) on delete cascade,
  roster_id       text not null check (char_length(roster_id) between 1 and 64),
  login_id        text not null unique check (login_id ~ '^APX-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$'),
  created_at      timestamptz not null default now(),
  unique (teacher_id, roster_id)
);

alter table public.student_logins enable row level security;

revoke all on public.student_logins from anon, authenticated;
grant select on public.student_logins to authenticated;

drop policy if exists "student logins: teacher reads own" on public.student_logins;
create policy "student logins: teacher reads own" on public.student_logins
  for select to authenticated using (teacher_id = auth.uid());

-- ---------------------------------------------------------------------------------------------------------------
-- Student logins get no workspace. Every other new account still gets its empty row (20261206000000).
-- ---------------------------------------------------------------------------------------------------------------

create or replace function public.create_workspace_for_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.raw_app_meta_data ->> 'account_type', '') = 'student_login' then
    return new;  -- a student reads their report through student_portal(), not through a workspace
  end if;
  insert into public.workspaces (user_id, data)
  values (new.id, '{}'::jsonb)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

revoke execute on function public.create_workspace_for_new_user() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- The student's own report: their record and the class header, read from the teacher's saved workspace.
-- Returns null when the caller is not a student login, or when the roster student no longer exists.
-- ---------------------------------------------------------------------------------------------------------------

create or replace function public.student_portal() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  link    public.student_logins%rowtype;
  cls     jsonb;
  student jsonb;
begin
  select * into link from public.student_logins where student_user_id = auth.uid();
  if not found then
    return null;
  end if;

  select w.data -> 'classData' into cls from public.workspaces w where w.user_id = link.teacher_id;
  if cls is null or jsonb_typeof(cls) <> 'object' or jsonb_typeof(cls -> 'students') is distinct from 'array' then
    return null;
  end if;

  select e.value into student
  from jsonb_array_elements(cls -> 'students') as e(value)
  where e.value ->> 'id' = link.roster_id
  limit 1;
  if student is null then
    return null;
  end if;

  return jsonb_build_object(
    'loginId', link.login_id,
    'class', jsonb_strip_nulls(jsonb_build_object(
      'id', cls -> 'id',
      'name', cls -> 'name',
      'academicYear', cls -> 'academicYear',
      'term', cls -> 'term',
      'schoolName', cls -> 'schoolName',
      'schoolMotto', cls -> 'schoolMotto',
      'schoolAddress', cls -> 'schoolAddress',
      'principalName', cls -> 'principalName',
      'teacherName', cls -> 'teacherName',
      'gradingSystem', cls -> 'gradingSystem',
      'passingPercentage', cls -> 'passingPercentage',
      'enableWeights', cls -> 'enableWeights',
      'reportCardTemplate', cls -> 'reportCardTemplate',
      'teacherSignature', cls -> 'teacherSignature',
      'principalSignature', cls -> 'principalSignature'
    )),
    'student', student
  );
end;
$$;

revoke execute on function public.student_portal() from public, anon;
grant execute on function public.student_portal() to authenticated;
