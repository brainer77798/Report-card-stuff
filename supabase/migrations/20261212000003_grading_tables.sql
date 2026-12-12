-- GradePilot • 0003 grading: scales, categories, assignments, results, history, publications.

create table public.grading_scales (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  scale_type text not null default 'letter' check (scale_type in ('letter', 'percentage', 'points', 'decimal')),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, name),
  unique (id, school_id)
);

create table public.grading_scale_levels (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  scale_id uuid not null,
  label text not null check (char_length(label) between 1 and 12),
  min_percent numeric(5, 2) not null check (min_percent between 0 and 100),
  gpa_points numeric(3, 2) check (gpa_points is null or gpa_points between 0 and 10),
  is_passing boolean not null default true,
  sort_order smallint not null default 0,
  unique (scale_id, label),
  unique (scale_id, min_percent),
  foreign key (scale_id, school_id) references public.grading_scales (id, school_id) on delete cascade
);

alter table public.schools
  add constraint schools_default_scale_fk foreign key (default_grading_scale_id) references public.grading_scales (id) on delete set null;
alter table public.class_subjects
  add constraint class_subjects_scale_fk foreign key (grading_scale_id, school_id) references public.grading_scales (id, school_id);

create table public.grading_categories (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  class_subject_id uuid not null,
  name text not null check (char_length(name) between 1 and 60),
  weight numeric(5, 2) not null check (weight between 0 and 100),
  color text not null default '#6366f1' check (color ~ '^#[0-9a-fA-F]{6}$'),
  drop_lowest smallint not null default 0 check (drop_lowest between 0 and 10),
  sort_order smallint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (class_subject_id, name),
  unique (id, school_id),
  foreign key (class_subject_id, school_id) references public.class_subjects (id, school_id) on delete cascade
);

create table public.assignments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  class_subject_id uuid not null,
  term_id uuid,
  category_id uuid,
  kind public.assignment_kind not null default 'assignment',
  title text not null check (char_length(title) between 1 and 160),
  description text,
  due_at timestamptz,
  max_points numeric(8, 2) not null default 100 check (max_points > 0),
  -- Relative weight of this item inside its category (1 = normal).
  weight numeric(5, 2) not null default 1 check (weight > 0),
  allow_extra_credit boolean not null default false,
  allow_submissions boolean not null default false,
  status public.publish_status not null default 'draft',
  published_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, school_id),
  foreign key (class_subject_id, school_id) references public.class_subjects (id, school_id) on delete cascade,
  foreign key (term_id, school_id) references public.academic_terms (id, school_id) on delete set null (term_id),
  foreign key (category_id, school_id) references public.grading_categories (id, school_id) on delete set null (category_id)
);
create index assignments_class_subject_idx on public.assignments (class_subject_id, status, due_at);
create index assignments_due_idx on public.assignments (school_id, due_at) where status = 'published';

create table public.assignment_attachments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  assignment_id uuid not null,
  storage_path text not null unique,
  file_name text not null check (char_length(file_name) <= 200),
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  uploaded_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (assignment_id, school_id) references public.assignments (id, school_id) on delete cascade
);
create index assignment_attachments_idx on public.assignment_attachments (assignment_id);

create table public.grade_publications (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  class_subject_id uuid not null,
  term_id uuid,
  assignment_id uuid,
  kind public.publication_kind not null,
  version integer not null default 1,
  -- Frozen copy of the grading configuration (weights, scale, rounding, calc version) at publish time.
  config_snapshot jsonb not null,
  note text,
  published_by uuid references public.profiles (id) on delete set null,
  published_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references public.profiles (id) on delete set null,
  unique (id, school_id),
  foreign key (class_subject_id, school_id) references public.class_subjects (id, school_id) on delete cascade,
  foreign key (assignment_id, school_id) references public.assignments (id, school_id) on delete cascade,
  foreign key (term_id, school_id) references public.academic_terms (id, school_id) on delete set null (term_id)
);
create index grade_publications_cs_idx on public.grade_publications (class_subject_id, kind, term_id);

create table public.assessment_results (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  assignment_id uuid not null,
  student_id uuid not null,
  score numeric(8, 2) check (score is null or score >= 0),
  status public.result_status not null default 'pending',
  is_late boolean not null default false,
  -- Student-visible progress on the work itself (not the grade).
  progress text not null default 'not_started' check (progress in ('not_started', 'in_progress', 'submitted', 'completed')),
  submitted_at timestamptz,
  is_published boolean not null default false,
  published_at timestamptz,
  publication_id uuid,
  graded_by uuid references public.profiles (id) on delete set null,
  graded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (assignment_id, student_id),
  unique (id, school_id),
  check (status <> 'graded' or score is not null),
  foreign key (assignment_id, school_id) references public.assignments (id, school_id) on delete cascade,
  foreign key (student_id, school_id) references public.students (id, school_id) on delete cascade,
  foreign key (publication_id, school_id) references public.grade_publications (id, school_id) on delete set null (publication_id)
);
create index assessment_results_student_idx on public.assessment_results (student_id, is_published);
create index assessment_results_assignment_idx on public.assessment_results (assignment_id);

create table public.grade_comments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  result_id uuid not null,
  author_id uuid references public.profiles (id) on delete set null,
  body text not null check (char_length(body) between 1 and 2000),
  visible_to_student boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (result_id, school_id) references public.assessment_results (id, school_id) on delete cascade
);
create index grade_comments_result_idx on public.grade_comments (result_id);

create table public.grade_history (
  id bigint generated always as identity primary key,
  school_id uuid not null references public.schools (id) on delete cascade,
  result_id uuid,
  assignment_id uuid not null,
  student_id uuid not null,
  change_type text not null check (change_type in ('created', 'updated', 'published', 'unpublished', 'correction')),
  old_score numeric(8, 2),
  new_score numeric(8, 2),
  old_status public.result_status,
  new_status public.result_status,
  old_is_late boolean,
  new_is_late boolean,
  reason text,
  changed_by uuid,
  changed_at timestamptz not null default now()
);
create index grade_history_result_idx on public.grade_history (result_id, changed_at desc);
create index grade_history_assignment_idx on public.grade_history (assignment_id);

-- Final computed grade per student for a published term snapshot.
create table public.term_grades (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  publication_id uuid not null,
  class_subject_id uuid not null,
  term_id uuid,
  student_id uuid not null,
  percentage numeric(7, 3),
  letter text,
  gpa_points numeric(3, 2),
  breakdown jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  unique (publication_id, student_id),
  foreign key (publication_id, school_id) references public.grade_publications (id, school_id) on delete cascade,
  foreign key (class_subject_id, school_id) references public.class_subjects (id, school_id) on delete cascade,
  foreign key (student_id, school_id) references public.students (id, school_id) on delete cascade
);
create index term_grades_student_idx on public.term_grades (student_id);
