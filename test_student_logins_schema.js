/**
 * Tests the student-login tables and functions (supabase/migrations/20261207000000_student_logins.sql) in an in-process
 * Postgres (PGlite). Every migration runs in order, as `supabase db push` applies them. Supabase's auth schema, auth.uid()
 * and the anon / authenticated roles are stubbed; everything else is the real SQL.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const MIGRATIONS = fs.readdirSync(path.join(__dirname, 'supabase', 'migrations')).filter((f) => f.endsWith('.sql')).sort();

const TEACHER = '00000000-0000-4000-8000-0000000000c1';
const OTHER_TEACHER = '00000000-0000-4000-8000-0000000000c2';
const STUDENT = '00000000-0000-4000-8000-0000000000d1';
const OTHER_STUDENT = '00000000-0000-4000-8000-0000000000d2';
const LINK_ID = 'APX-7KQ2-M9WX';

const PRELUDE = `
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (
    id uuid primary key,
    raw_app_meta_data jsonb not null default '{}'::jsonb
  );
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
`;

const CLASS_WITH_TWO = {
  id: 'cls_grade9',
  name: 'Grade 9 Mathematics',
  academicYear: '2026-2027',
  term: 'Fall Final',
  schoolName: 'Apex International Academy',
  teacherName: 'Ms. Rivera',
  gradingSystem: 'us',
  passingPercentage: 40,
  reportCardTemplate: 'modern',
  internalNote: 'TEACHER ONLY: plan for next term',
  students: [
    { id: 'std_ada', name: 'Ada Lovelace', rollNo: '1', className: 'General', subjects: [{ id: 1, name: 'Maths', obtained: 91, max: 100, credits: 1 }] },
    { id: 'std_alan', name: 'Alan Turing', rollNo: '2', className: 'General', subjects: [{ id: 1, name: 'Maths', obtained: 55, max: 100, credits: 1 }] },
  ],
};

async function main() {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite();
  await db.exec(PRELUDE);

  // the accounts that exist before the migrations run
  await db.query('insert into auth.users (id) values ($1), ($2)', [TEACHER, OTHER_TEACHER]);
  for (const file of MIGRATIONS) {
    await db.exec(fs.readFileSync(path.join(__dirname, 'supabase', 'migrations', file), 'utf8'));
  }

  async function as(userId, sql, params = []) {
    await db.exec(`reset role; set request.jwt.claim.sub = '${userId || ''}';`);
    await db.exec(userId ? 'set role authenticated;' : 'set role anon;');
    return db.query(sql, params);
  }
  async function refused(userId, sql, params, pattern) {
    let failed = null;
    try {
      await as(userId, sql, params);
    } catch (err) {
      failed = err;
    }
    assert.ok(failed, `expected the database to refuse: ${sql.slice(0, 70)}`);
    assert.match(failed.message, pattern);
  }
  const owner = (sql, params = []) => db.exec('reset role;').then(() => db.query(sql, params));

  // ------------------------------------------------------------ the teacher saves a class, then a login is linked to one student
  await as(TEACHER, 'insert into public.workspaces (user_id, data) values ($1, $2::jsonb) on conflict (user_id) do update set data = excluded.data', [
    TEACHER,
    JSON.stringify({ classData: CLASS_WITH_TWO }),
  ]);
  await owner(
    `insert into auth.users (id, raw_app_meta_data) values ($1, '{"account_type":"student_login"}'), ($2, '{"account_type":"student_login"}')`,
    [STUDENT, OTHER_STUDENT],
  );
  await owner('insert into public.student_logins (student_user_id, teacher_id, roster_id, login_id) values ($1, $2, $3, $4)', [STUDENT, TEACHER, 'std_ada', LINK_ID]);
  await owner('insert into public.student_logins (student_user_id, teacher_id, roster_id, login_id) values ($1, $2, $3, $4)', [OTHER_STUDENT, TEACHER, 'std_alan', 'APX-2222-3333']);

  // ------------------------------------------------------------ student logins get no workspace; teachers still do
  const studentRow = await owner('select count(*)::int as n from public.workspaces where user_id = $1', [STUDENT]);
  assert.strictEqual(studentRow.rows[0].n, 0, 'a student login gets no workspace row');
  const teacherRow = await owner('select count(*)::int as n from public.workspaces where user_id = $1', [OTHER_TEACHER]);
  assert.strictEqual(teacherRow.rows[0].n, 1, 'other accounts still get their empty row');
  console.log('✓ A student login gets no workspace row; a teacher account still gets its own.');

  // ------------------------------------------------------------ the student sees only their own record and the class header
  const portal = (await as(STUDENT, 'select public.student_portal() as p')).rows[0].p;
  assert.strictEqual(portal.loginId, LINK_ID);
  assert.strictEqual(portal.student.id, 'std_ada');
  assert.strictEqual(portal.student.name, 'Ada Lovelace');
  assert.strictEqual(portal.student.subjects[0].obtained, 91);
  assert.strictEqual(portal.class.name, 'Grade 9 Mathematics');
  assert.strictEqual(portal.class.reportCardTemplate, 'modern');
  assert.strictEqual(portal.class.teacherName, 'Ms. Rivera');
  assert.strictEqual(portal.class.students, undefined, 'the class list is not part of the answer');
  assert.strictEqual(portal.class.internalNote, undefined, 'teacher-only notes are not part of the answer');
  const text = JSON.stringify(portal);
  assert.ok(!text.includes('Alan Turing'), 'no other student appears in the answer');
  assert.ok(!text.includes('TEACHER ONLY'), 'no teacher-only data appears in the answer');
  console.log('✓ A student sees their own record and the class header; no other student or teacher-only data.');

  // ------------------------------------------------------------ who may call the portal
  assert.strictEqual((await as(TEACHER, 'select public.student_portal() as p')).rows[0].p, null, 'a teacher gets no student report');
  await refused(null, 'select public.student_portal()', [], /permission denied/);
  const other = (await as(OTHER_STUDENT, 'select public.student_portal() as p')).rows[0].p;
  assert.strictEqual(other.student.id, 'std_alan', 'each login sees only the student it is linked to');
  console.log('✓ Teachers get no student report, anonymous visitors are refused, and each login sees only its own student.');

  // ------------------------------------------------------------ students cannot read anything else
  assert.strictEqual((await as(STUDENT, 'select * from public.workspaces')).rows.length, 0, 'a student cannot read any workspace');
  assert.strictEqual((await as(STUDENT, 'select * from public.student_logins')).rows.length, 0, 'a student cannot read the links');
  const tampered = await as(STUDENT, 'update public.workspaces set data = $1::jsonb where user_id = $2', ['{"classData":{}}', TEACHER]);
  assert.strictEqual(tampered.affectedRows, 0, 'an update to a teacher’s workspace changes nothing (row-level security hides the row)');
  assert.strictEqual((await owner('select count(*)::int as n from public.workspaces where user_id = $1 and data ? $2', [TEACHER, 'classData'])).rows[0].n, 1, 'the teacher’s class is unchanged');
  console.log('✓ A student cannot read or change any workspace or link.');

  // ------------------------------------------------------------ teachers read their own links only, and cannot write them
  const mine = (await as(TEACHER, 'select roster_id, login_id from public.student_logins order by roster_id')).rows;
  assert.deepStrictEqual(mine.map((r) => r.roster_id), ['std_ada', 'std_alan'], 'a teacher sees the logins they created');
  assert.deepStrictEqual(Object.keys(mine[0]).sort(), ['login_id', 'roster_id'], 'and the table holds no password');
  assert.strictEqual((await as(OTHER_TEACHER, 'select * from public.student_logins')).rows.length, 0, 'another teacher sees none of them');
  await refused(TEACHER, 'insert into public.student_logins (student_user_id, teacher_id, roster_id, login_id) values ($1, $2, $3, $4)', [OTHER_TEACHER, TEACHER, 'std_x', 'APX-9999-9999'], /permission denied/);
  await refused(TEACHER, 'delete from public.student_logins', [], /permission denied/);
  await refused(null, 'select * from public.student_logins', [], /permission denied/);
  console.log('✓ A teacher reads only their own login IDs; nobody can write the links from the browser.');

  // ------------------------------------------------------------ a roster student who is removed no longer has a report
  await as(TEACHER, 'update public.workspaces set data = $1::jsonb where user_id = $2', [JSON.stringify({ classData: { ...CLASS_WITH_TWO, students: [CLASS_WITH_TWO.students[1]] } }), TEACHER]);
  assert.strictEqual((await as(STUDENT, 'select public.student_portal() as p')).rows[0].p, null, 'a student removed from the class gets no report');
  await as(TEACHER, 'update public.workspaces set data = $1::jsonb where user_id = $2', [JSON.stringify({ classData: CLASS_WITH_TWO }), TEACHER]);
  assert.strictEqual((await as(STUDENT, 'select public.student_portal() as p')).rows[0].p.student.id, 'std_ada', 'and it comes back when they are restored');
  console.log('✓ A student removed from the saved class sees no report until they are back in it.');

  // ------------------------------------------------------------ deleting accounts
  await owner('delete from auth.users where id = $1', [STUDENT]);
  assert.strictEqual((await owner('select count(*)::int as n from public.student_logins where student_user_id = $1', [STUDENT])).rows[0].n, 0, 'deleting a student login removes its link');
  await owner('delete from auth.users where id = $1', [TEACHER]);
  assert.strictEqual((await owner('select count(*)::int as n from public.student_logins where teacher_id = $1', [TEACHER])).rows[0].n, 0, 'deleting a teacher removes their links');
  assert.strictEqual((await owner('select count(*)::int as n from public.workspaces where user_id = $1', [TEACHER])).rows[0].n, 0, 'and the teacher’s workspace');
  console.log('✓ Deleting a student login or a teacher removes the links (the Edge Function removes the student accounts).');

  // ------------------------------------------------------------ the trigger skips student logins for every later sign-up too
  await owner(`insert into auth.users (id, raw_app_meta_data) values ($1, '{"account_type":"student_login"}')`, ['00000000-0000-4000-8000-0000000000e1']);
  assert.strictEqual((await owner('select count(*)::int as n from public.workspaces where user_id = $1', ['00000000-0000-4000-8000-0000000000e1'])).rows[0].n, 0);
  await owner(`insert into auth.users (id) values ($1)`, ['00000000-0000-4000-8000-0000000000e2']);
  assert.strictEqual((await owner('select count(*)::int as n from public.workspaces where user_id = $1', ['00000000-0000-4000-8000-0000000000e2'])).rows[0].n, 1, 'a teacher account created later still gets its row');
  console.log('✓ The sign-up trigger skips student logins and keeps creating rows for teacher accounts.');

  await db.exec('reset role;');
  console.log('\nStudent login table checks passed.');
}

main().catch((err) => {
  console.error('Student login table test FAILED:', err);
  process.exit(1);
});
