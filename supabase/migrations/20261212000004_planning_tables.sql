-- GradePilot • 0004 attendance, planner, notifications, exports, audit.

create table public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  class_id uuid not null,
  student_id uuid not null,
  attendance_date date not null,
  status public.attendance_status not null,
  note text check (note is null or char_length(note) <= 500),
  recorded_by uuid references public.profiles (id) on delete set null,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (class_id, student_id, attendance_date),
  foreign key (class_id, school_id) references public.classes (id, school_id) on delete cascade,
  foreign key (student_id, school_id) references public.students (id, school_id) on delete cascade
);
create index attendance_student_idx on public.attendance_records (student_id, attendance_date desc);
create index attendance_class_date_idx on public.attendance_records (class_id, attendance_date desc);

create table public.planner_events (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools (id) on delete cascade,
  created_by uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  description text check (description is null or char_length(description) <= 2000),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  all_day boolean not null default false,
  timezone text not null default 'UTC',
  category public.event_category not null default 'reminder',
  class_id uuid,
  visibility public.event_visibility not null default 'private',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at >= starts_at),
  check (visibility <> 'class' or class_id is not null),
  foreign key (class_id, school_id) references public.classes (id, school_id) on delete cascade
);
create index planner_events_school_idx on public.planner_events (school_id, starts_at);
create index planner_events_creator_idx on public.planner_events (created_by, starts_at);

create table public.planner_reminders (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools (id) on delete cascade,
  event_id uuid not null references public.planner_events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  remind_at timestamptz not null,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (event_id, user_id, remind_at)
);
create index planner_reminders_due_idx on public.planner_reminders (remind_at) where sent_at is null;

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  school_id uuid references public.schools (id) on delete cascade,
  type public.notification_type not null,
  title text not null check (char_length(title) <= 200),
  body text check (body is null or char_length(body) <= 1000),
  link text check (link is null or link like '/%'),
  metadata jsonb not null default '{}'::jsonb,
  is_read boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, is_read, created_at desc);

create table public.notification_preferences (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  assignments boolean not null default true,
  deadlines boolean not null default true,
  grades boolean not null default true,
  feedback boolean not null default true,
  attendance boolean not null default true,
  reminders boolean not null default true,
  announcements boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.report_exports (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools (id) on delete cascade,
  requested_by uuid not null references public.profiles (id) on delete cascade,
  report_kind text not null check (report_kind in ('report_card', 'class_report', 'subject_report', 'grade_report', 'attendance_report', 'term_summary')),
  format public.export_format not null,
  params jsonb not null default '{}'::jsonb,
  status text not null default 'completed' check (status in ('completed', 'failed')),
  storage_path text,
  row_count integer,
  created_at timestamptz not null default now()
);
create index report_exports_school_idx on public.report_exports (school_id, created_at desc);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  school_id uuid,
  actor_id uuid,
  action text not null,
  entity_type text,
  entity_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_school_idx on public.audit_logs (school_id, created_at desc);

-- Fixed-window counters for server-side abuse prevention. No client access: service role only.
create table public.rate_limits (
  bucket_key text not null,
  window_start timestamptz not null,
  hits integer not null default 1,
  primary key (bucket_key, window_start)
);

-- updated_at triggers
do $$
declare t text;
begin
  foreach t in array array[
    'profiles','schools','school_memberships','academic_years','academic_terms','subjects','classes','students',
    'class_enrollments','class_subjects','grading_scales','grading_categories','assignments','assessment_results',
    'grade_comments','attendance_records','planner_events','notification_preferences'
  ] loop
    execute format('create trigger set_updated_at before update on public.%I for each row execute function private.set_updated_at()', t);
  end loop;
end $$;
