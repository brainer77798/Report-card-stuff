-- GradePilot • 0009 Storage: private buckets + object policies.
-- Path conventions (first folders are authorisation inputs, never trusted client metadata):
--   avatars:                users/{user_id}/{file}  |  {school_id}/students/{student_id}/{file}
--   assignment-attachments: {school_id}/{assignment_id}/{file}
--   reports:                {school_id}/{user_id}/{file}

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('avatars', 'avatars', false, 2097152, array['image/jpeg', 'image/png', 'image/webp']),
  ('assignment-attachments', 'assignment-attachments', false, 10485760, array[
    'application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'text/plain', 'text/csv',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation']),
  ('reports', 'reports', false, 20971520, array[
    'application/pdf', 'text/csv', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create function private.is_uuid(p text)
returns boolean language sql immutable set search_path = ''
as $$ select p ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' $$;

create function private.can_read_avatar(p_name text)
returns boolean language plpgsql stable security definer set search_path = ''
as $$
declare
  f text[] := storage.foldername(p_name);
begin
  if coalesce(array_length(f, 1), 0) < 2 then return false; end if;
  if f[1] = 'users' then
    return private.is_uuid(f[2]) and private.can_view_profile(f[2]::uuid);
  end if;
  if private.is_uuid(f[1]) and f[2] = 'students' and array_length(f, 1) >= 3 and private.is_uuid(f[3]) then
    return private.is_school_staff(f[1]::uuid) or private.is_own_student(f[3]::uuid);
  end if;
  return false;
end;
$$;

create function private.can_write_avatar(p_name text)
returns boolean language plpgsql stable security definer set search_path = ''
as $$
declare
  f text[] := storage.foldername(p_name);
begin
  if coalesce(array_length(f, 1), 0) < 2 then return false; end if;
  if f[1] = 'users' then
    return f[2] = (select auth.uid())::text and private.is_active_user();
  end if;
  if private.is_uuid(f[1]) and f[2] = 'students' and array_length(f, 1) >= 3 then
    return private.is_school_staff(f[1]::uuid);
  end if;
  return false;
end;
$$;

create function private.can_read_attachment(p_name text)
returns boolean language plpgsql stable security definer set search_path = ''
as $$
declare
  f text[] := storage.foldername(p_name);
begin
  if coalesce(array_length(f, 1), 0) < 2 or not private.is_uuid(f[1]) or not private.is_uuid(f[2]) then return false; end if;
  return exists (
    select 1 from public.assignments a
    where a.id = f[2]::uuid and a.school_id = f[1]::uuid
      and (private.manages_class_subject(a.class_subject_id)
           or (a.status = 'published' and private.student_in_class_subject(a.class_subject_id)))
  );
end;
$$;

create function private.can_manage_attachment(p_name text)
returns boolean language plpgsql stable security definer set search_path = ''
as $$
declare
  f text[] := storage.foldername(p_name);
begin
  if coalesce(array_length(f, 1), 0) < 2 or not private.is_uuid(f[1]) or not private.is_uuid(f[2]) then return false; end if;
  return exists (
    select 1 from public.assignments a
    where a.id = f[2]::uuid and a.school_id = f[1]::uuid and private.manages_class_subject(a.class_subject_id)
  );
end;
$$;

create function private.can_use_report_path(p_name text, p_admin_read boolean)
returns boolean language plpgsql stable security definer set search_path = ''
as $$
declare
  f text[] := storage.foldername(p_name);
begin
  if coalesce(array_length(f, 1), 0) < 2 or not private.is_uuid(f[1]) or not private.is_uuid(f[2]) then return false; end if;
  if f[2] = (select auth.uid())::text and private.is_school_member(f[1]::uuid) then return true; end if;
  return p_admin_read and private.has_school_role(f[1]::uuid, 'school_admin');
end;
$$;

grant execute on all functions in schema private to authenticated, service_role;

create policy avatars_read on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and private.can_read_avatar(name));
create policy avatars_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and private.can_write_avatar(name));
create policy avatars_update on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and private.can_write_avatar(name))
  with check (bucket_id = 'avatars' and private.can_write_avatar(name));
create policy avatars_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and private.can_write_avatar(name));

create policy attachments_read on storage.objects for select to authenticated
  using (bucket_id = 'assignment-attachments' and private.can_read_attachment(name));
create policy attachments_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'assignment-attachments' and private.can_manage_attachment(name));
create policy attachments_delete on storage.objects for delete to authenticated
  using (bucket_id = 'assignment-attachments' and private.can_manage_attachment(name));

create policy reports_read on storage.objects for select to authenticated
  using (bucket_id = 'reports' and private.can_use_report_path(name, true));
create policy reports_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'reports' and private.can_use_report_path(name, false));
create policy reports_delete on storage.objects for delete to authenticated
  using (bucket_id = 'reports' and private.can_use_report_path(name, false));
