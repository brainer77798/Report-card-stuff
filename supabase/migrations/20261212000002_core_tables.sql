-- GradePilot • 0002 core tables: identity, tenancy, academic structure.
-- Every tenant-owned table carries school_id. Cross-table references that must stay inside one
-- school use composite foreign keys (id, school_id) so the database itself refuses cross-school links.

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text not null default '' check (char_length(full_name) <= 120),
  avatar_path text,
  -- What the user said they wanted at signup. This is a UI hint only and grants NO privileges.
  signup_intent text not null default 'teacher' check (signup_intent in ('teacher', 'student', 'school_admin')),
  job_title text check (job_title is null or char_length(job_title) <= 120),
  bio text check (bio is null or char_length(bio) <= 1000),
  teaching_subjects text[] not null default '{}',
  timezone text not null default 'UTC',
  locale text not null default 'en',
  theme text not null default 'system' check (theme in ('light', 'dark', 'system')),
  is_platform_admin boolean not null default false,
  status text not null default 'active' check (status in ('active', 'suspended')),
  email_verified_at timestamptz,
  onboarding_completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.schools (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 160),
  kind text not null default 'school' check (kind in ('school', 'individual')),
  contact_email text check (contact_email is null or contact_email like '%_@_%'),
  contact_phone text,
  address text,
  country text,
  timezone text not null default 'UTC',
  logo_path text,
  default_grading_scale_id uuid,
  status public.record_status not null default 'active',
  settings jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.school_memberships (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.school_role not null,
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, user_id, role)
);
create index school_memberships_user_idx on public.school_memberships (user_id, status);

create table public.academic_years (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  starts_on date not null,
  ends_on date not null,
  is_current boolean not null default false,
  status public.record_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on > starts_on),
  unique (school_id, name),
  unique (id, school_id)
);
create unique index academic_years_one_current on public.academic_years (school_id) where is_current;

create table public.academic_terms (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  academic_year_id uuid not null,
  name text not null check (char_length(name) between 1 and 80),
  starts_on date not null,
  ends_on date not null,
  sort_order smallint not null default 0,
  is_current boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on > starts_on),
  unique (academic_year_id, name),
  unique (id, school_id),
  foreign key (academic_year_id, school_id) references public.academic_years (id, school_id) on delete cascade
);
create unique index academic_terms_one_current on public.academic_terms (school_id) where is_current;
create index academic_terms_year_idx on public.academic_terms (academic_year_id);

create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  code text check (code is null or char_length(code) <= 24),
  description text,
  color text not null default '#4f46e5' check (color ~ '^#[0-9a-fA-F]{6}$'),
  -- Template copied into grading_categories when the subject is assigned to a class.
  category_template jsonb not null default '[{"name":"Homework","weight":20},{"name":"Quizzes","weight":20},{"name":"Tests","weight":30},{"name":"Exams","weight":30}]'::jsonb,
  status public.record_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, name),
  unique (id, school_id)
);
create unique index subjects_code_unique on public.subjects (school_id, lower(code)) where code is not null;

create table public.classes (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  academic_year_id uuid not null,
  name text not null check (char_length(name) between 1 and 120),
  grade_level text,
  section text,
  room text,
  capacity integer check (capacity is null or capacity > 0),
  homeroom_teacher_id uuid references public.profiles (id) on delete set null,
  status public.record_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (academic_year_id, name),
  unique (id, school_id),
  foreign key (academic_year_id, school_id) references public.academic_years (id, school_id) on delete restrict
);
create index classes_school_idx on public.classes (school_id, status);
create index classes_homeroom_idx on public.classes (homeroom_teacher_id);

-- A roster entry. Exists independently of a login so staff can enrol students before they sign up.
create table public.students (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  student_number text check (student_number is null or char_length(student_number) <= 40),
  full_name text not null check (char_length(full_name) between 1 and 120),
  email text check (email is null or email like '%_@_%'),
  grade_level text,
  enrollment_date date not null default current_date,
  status public.student_status not null default 'active',
  avatar_path text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, school_id)
);
create unique index students_number_unique on public.students (school_id, lower(student_number)) where student_number is not null;
create unique index students_user_unique on public.students (school_id, user_id) where user_id is not null;
create index students_user_idx on public.students (user_id);
create index students_search_idx on public.students (school_id, lower(full_name));

create table public.school_invitations (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools (id) on delete cascade,
  email text check (email is null or email like '%_@_%'),
  role public.school_role not null,
  student_id uuid,
  -- 244 bits from the server CSPRNG; shared with the invitee out-of-band. Never logged.
  token text not null unique default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  status public.invitation_status not null default 'pending',
  expires_at timestamptz not null default (now() + interval '14 days'),
  invited_by uuid references public.profiles (id) on delete set null,
  accepted_by uuid references public.profiles (id) on delete set null,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (student_id, school_id) references public.students (id, school_id) on delete cascade
);
create index school_invitations_school_idx on public.school_invitations (school_id, status);

create table public.class_enrollments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  class_id uuid not null,
  student_id uuid not null,
  enrolled_on date not null default current_date,
  left_on date,
  status text not null default 'active' check (status in ('active', 'withdrawn', 'transferred')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (class_id, student_id),
  foreign key (class_id, school_id) references public.classes (id, school_id) on delete cascade,
  foreign key (student_id, school_id) references public.students (id, school_id) on delete cascade
);
create index class_enrollments_student_idx on public.class_enrollments (student_id);

create table public.class_subjects (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  class_id uuid not null,
  subject_id uuid not null,
  grading_scale_id uuid,
  calc_method text not null default 'total_points' check (calc_method in ('total_points', 'average_percent')),
  rounding_mode text not null default 'half_up' check (rounding_mode in ('half_up', 'half_even', 'floor', 'ceil')),
  rounding_precision smallint not null default 2 check (rounding_precision between 0 and 4),
  -- Bumped whenever weights/scale/rounding change; stored with every publication snapshot.
  grading_config_version integer not null default 1,
  status public.record_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (class_id, subject_id),
  unique (id, school_id),
  foreign key (class_id, school_id) references public.classes (id, school_id) on delete cascade,
  foreign key (subject_id, school_id) references public.subjects (id, school_id) on delete restrict
);
create index class_subjects_class_idx on public.class_subjects (class_id);

create table public.teacher_assignments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  class_subject_id uuid not null,
  teacher_id uuid not null references public.profiles (id) on delete cascade,
  is_primary boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (class_subject_id, teacher_id),
  foreign key (class_subject_id, school_id) references public.class_subjects (id, school_id) on delete cascade
);
create index teacher_assignments_teacher_idx on public.teacher_assignments (teacher_id);
