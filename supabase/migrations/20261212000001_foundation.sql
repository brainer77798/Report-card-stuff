-- GradePilot • 0001 foundation: private schema, enums, shared trigger helpers.
-- The `private` schema is NOT exposed through the Data API (PostgREST); it holds the
-- SECURITY DEFINER helpers used by RLS policies and triggers.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

create type public.school_role as enum ('school_admin', 'teacher', 'student');
create type public.record_status as enum ('active', 'archived');
create type public.student_status as enum ('active', 'inactive', 'graduated', 'withdrawn');
create type public.assignment_kind as enum ('assignment', 'assessment');
create type public.publish_status as enum ('draft', 'published', 'archived');
create type public.result_status as enum ('pending', 'graded', 'missing', 'excused');
create type public.attendance_status as enum ('present', 'absent', 'late', 'excused');
create type public.event_category as enum ('class', 'assignment', 'exam', 'study', 'school_event', 'reminder', 'milestone');
create type public.event_visibility as enum ('private', 'class', 'school');
create type public.notification_type as enum ('assignment', 'deadline', 'grade', 'feedback', 'attendance', 'reminder', 'announcement', 'system');
create type public.invitation_status as enum ('pending', 'accepted', 'revoked', 'expired');
create type public.export_format as enum ('pdf', 'csv', 'xlsx');
create type public.publication_kind as enum ('assignment', 'term');

create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
