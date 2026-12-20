import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';

/**
 * In-process Postgres (PGlite) harness that mimics the parts of Supabase our migrations rely on:
 *  - roles anon / authenticated / service_role (+ Supabase's default table privileges)
 *  - auth.users, auth.uid(), auth.jwt(), auth.role()
 *  - storage.buckets / storage.objects / storage.foldername()
 * It runs the REAL migration files from supabase/migrations in order.
 * It is NOT a replacement for testing against a real Supabase stack (see docs/testing.md).
 */
const BOOTSTRAP = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create schema storage;
grant usage on schema public, auth, storage to anon, authenticated, service_role;

create table auth.users (
  instance_id uuid, aud text, role text,
  id uuid primary key default gen_random_uuid(),
  email text,
  encrypted_password text,
  raw_app_meta_data jsonb,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  email_confirmed_at timestamptz,
  confirmation_token text, recovery_token text, email_change text, email_change_token_new text,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create table auth.identities (
  id uuid primary key, user_id uuid references auth.users (id) on delete cascade, identity_data jsonb,
  provider text, provider_id text, last_sign_in_at timestamptz, created_at timestamptz, updated_at timestamptz
);
-- Stand-ins for pgcrypto. Real Supabase installs it in the "extensions" schema, not in public,
-- and so do these, so they stay out of the public schema the type generator reads.
-- Only supabase/seed.sql uses them.
create schema extensions;
grant usage on schema extensions to anon, authenticated, service_role;
create function extensions.gen_salt(text) returns text language sql as $$ select 'salt' $$;
create function extensions.crypt(text, text) returns text language sql as $$ select 'hashed:' || $1 $$;
set search_path to public, extensions;
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                  (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid
$$;
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
create function auth.role() returns text language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
                  (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'))::text
$$;
grant execute on all functions in schema auth to anon, authenticated, service_role;

create table storage.buckets (
  id text primary key, name text not null, public boolean not null default false,
  file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text, owner uuid, created_at timestamptz default now()
);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language plpgsql immutable as $$
declare _parts text[];
begin
  select string_to_array(name, '/') into _parts;
  return _parts[1:array_length(_parts, 1) - 1];
end $$;
grant select, insert, update, delete on storage.objects to authenticated;
grant select on storage.buckets to authenticated;

-- Supabase grants everything on new public objects to the API roles by default; our migrations must tighten it.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`;

export type TestDb = Awaited<ReturnType<typeof createTestDb>>;

export async function createTestDb() {
  const pg = new PGlite();
  await pg.exec(BOOTSTRAP);
  const dir = path.resolve(__dirname, '../../../supabase/migrations');
  for (const file of fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    try {
      await pg.exec(fs.readFileSync(path.join(dir, file), 'utf8'));
    } catch (e) {
      throw new Error(`Migration ${file} failed: ${(e as Error).message}`);
    }
  }

  /** Create an auth user (the on_auth_user_created trigger builds the profile). */
  async function createUser(opts: {
    email: string;
    name?: string;
    intent?: string;
    verified?: boolean;
  }) {
    const meta = JSON.stringify({
      full_name: opts.name ?? opts.email.split('@')[0],
      signup_intent: opts.intent ?? 'teacher',
    });
    const res = await pg.query<{ id: string }>(
      `insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1, $2::jsonb, ${opts.verified === false ? 'null' : 'now()'}) returning id`,
      [opts.email, meta],
    );
    return res.rows[0]!.id;
  }

  async function withRole<T>(
    role: string,
    claims: Record<string, unknown> | null,
    fn: () => Promise<T>,
  ): Promise<T> {
    await pg.exec(`reset role`);
    if (claims)
      await pg.query(`select set_config('request.jwt.claims', $1, false)`, [
        JSON.stringify(claims),
      ]);
    else await pg.query(`select set_config('request.jwt.claims', '', false)`);
    await pg.exec(`set role ${role}`);
    try {
      return await fn();
    } finally {
      await pg.exec(`reset role`);
      await pg.query(`select set_config('request.jwt.claims', '', false)`);
    }
  }

  const asUser = <T>(userId: string, fn: () => Promise<T>) =>
    withRole('authenticated', { sub: userId, role: 'authenticated' }, fn);
  const asAnon = <T>(fn: () => Promise<T>) => withRole('anon', { role: 'anon' }, fn);
  const asService = <T>(fn: () => Promise<T>) =>
    withRole('service_role', { role: 'service_role' }, fn);

  /** Run a query expecting failure and return the Postgres error message. */
  async function fails(sql: string, params: unknown[] = []): Promise<string> {
    // Each failing statement runs inside a savepoint-free implicit transaction in PGlite.
    try {
      await pg.query(sql, params);
    } catch (e) {
      return (e as Error).message;
    }
    throw new Error(`Expected statement to fail but it succeeded: ${sql}`);
  }

  return { pg, createUser, asUser, asAnon, asService, fails };
}
