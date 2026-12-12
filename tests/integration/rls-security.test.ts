import { beforeAll, describe, expect, it } from 'vitest';
import { buildWorld, type World } from './helpers/fixture';

let w: World;
beforeAll(async () => {
  w = await buildWorld();
}, 180_000);

const rows = async <T = Record<string, unknown>>(
  user: string,
  sql: string,
  params: unknown[] = [],
) => w.db.asUser(user, async () => (await w.db.pg.query<T>(sql, params)).rows);
const failsAs = (user: string, sql: string, params: unknown[] = []) =>
  w.db.asUser(user, () => w.db.fails(sql, params));

describe('identity & privilege escalation', () => {
  it('creates a profile via trigger and clamps hostile signup metadata', async () => {
    const id = await w.db.createUser({
      email: 'hostile@x.test',
      name: 'X'.repeat(500),
      intent: 'platform_admin',
    });
    const p = (
      await w.db.pg.query<{ signup_intent: string; full_name: string; is_platform_admin: boolean }>(
        `select * from public.profiles where id = $1`,
        [id],
      )
    ).rows[0]!;
    expect(p.signup_intent).toBe('teacher');
    expect(p.full_name.length).toBe(120);
    expect(p.is_platform_admin).toBe(false);
  });

  it('lets a user edit permitted profile fields only', async () => {
    await w.db.asUser(w.teacherA1, async () => {
      await w.db.pg.query(
        `update public.profiles set full_name = 'Teacher One', bio = 'hi' where id = $1`,
        [w.teacherA1],
      );
    });
    for (const col of [
      'is_platform_admin = true',
      "status = 'suspended'",
      "email = 'evil@x.test'",
      'email_verified_at = null',
      "signup_intent = 'school_admin'",
    ]) {
      const msg = await failsAs(w.teacherA1, `update public.profiles set ${col} where id = $1`, [
        w.teacherA1,
      ]);
      expect(msg).toMatch(/permission denied|only be changed by the system/i);
    }
  });

  it('prevents users promoting themselves through memberships', async () => {
    expect(
      await failsAs(
        w.teacherA1,
        `update public.school_memberships set role = 'school_admin' where user_id = $1`,
        [w.teacherA1],
      ),
    ).toMatch(/permission denied/i);
    expect(
      await failsAs(
        w.teacherA1,
        `insert into public.school_memberships (school_id, user_id, role) values ($1,$2,'school_admin')`,
        [w.schoolA, w.teacherA1],
      ),
    ).toMatch(/permission denied|row-level security/i);
    expect(
      await failsAs(
        w.studentA1,
        `insert into public.school_memberships (school_id, user_id, role) values ($1,$2,'teacher')`,
        [w.schoolA, w.studentA1],
      ),
    ).toMatch(/permission denied|row-level security/i);
  });

  it('blocks anonymous access to every table', async () => {
    const msg = await w.db.asAnon(() => w.db.fails(`select * from public.profiles`));
    expect(msg).toMatch(/permission denied/i);
    const msg2 = await w.db.asAnon(() => w.db.fails(`select public.create_school('x y','school')`));
    expect(msg2).toMatch(/permission denied/i);
  });

  it('refuses unverified users any protected data or school creation', async () => {
    const own = await rows(w.unverified, `select * from public.profiles where id = $1`, [
      w.unverified,
    ]);
    expect(own).toHaveLength(0);
    const msg = await failsAs(
      w.unverified,
      `select public.create_school('Sneaky School','school')`,
    );
    expect(msg).toMatch(/Verify your email/i);
  });

  it('syncs email verification from auth.users', async () => {
    await w.db.pg.exec(
      `update auth.users set email_confirmed_at = now() where id = '${w.unverified}'`,
    );
    const own = await rows(w.unverified, `select id from public.profiles where id = $1`, [
      w.unverified,
    ]);
    expect(own).toHaveLength(1);
  });

  it('suspended users lose access immediately', async () => {
    const id = await w.db.createUser({ email: 'susp@x.test' });
    await w.db.pg.exec(`update public.profiles set status = 'suspended' where id = '${id}'`);
    expect(await rows(id, `select * from public.profiles where id = $1`, [id])).toHaveLength(0);
  });

  it('protects the last school administrator', async () => {
    const msg = await w.db.asUser(w.adminA, () =>
      w.db.fails(
        `delete from public.school_memberships where user_id = $1 and role = 'school_admin'`,
        [w.adminA],
      ),
    );
    expect(msg).toMatch(/at least one active administrator/i);
  });
});

describe('school isolation', () => {
  it("hides another school's data from admins, teachers and students", async () => {
    expect(
      await rows(w.adminB, `select id from public.schools where id = $1`, [w.schoolA]),
    ).toHaveLength(0);
    expect(
      await rows(w.adminB, `select id from public.students where school_id = $1`, [w.schoolA]),
    ).toHaveLength(0);
    expect(
      await rows(w.adminA, `select id from public.students where school_id = $1`, [w.schoolB]),
    ).toHaveLength(0);
    expect(
      await rows(w.teacherA1, `select id from public.classes where school_id = $1`, [w.schoolB]),
    ).toHaveLength(0);
    expect(await rows(w.studentB1, `select id from public.assignments`)).toHaveLength(0);
  });

  it('blocks writes into another school', async () => {
    const msg = await failsAs(
      w.adminB,
      `insert into public.subjects (school_id, name) values ($1,'Injected')`,
      [w.schoolA],
    );
    expect(msg).toMatch(/row-level security/i);
    expect(
      await rows(w.adminB, `update public.schools set name = 'pwned' where id = $1 returning id`, [
        w.schoolA,
      ]),
    ).toHaveLength(0);
    const after = (
      await w.db.pg.query<{ name: string }>(`select name from public.schools where id = $1`, [
        w.schoolA,
      ])
    ).rows[0]!;
    expect(after.name).toBe('Alpha Academy');
  });

  it('refuses cross-school links at the database level (composite foreign keys)', async () => {
    const msg = await w.db.fails(
      `insert into public.class_enrollments (school_id, class_id, student_id) values ($1,$2,$3)`,
      [w.schoolB, w.classA, w.stuB1],
    );
    expect(msg).toMatch(/foreign key|violates/i);
  });
});

describe('student record privacy', () => {
  it('students see only their own roster entry', async () => {
    const r = await rows<{ id: string }>(w.studentA1, `select id from public.students`);
    expect(r.map((x) => x.id)).toEqual([w.stuA1]);
  });

  it('students cannot see results until published, and never see classmates', async () => {
    expect(await rows(w.studentA1, `select id from public.assessment_results`)).toHaveLength(0);
    await w.db.asUser(w.teacherA1, () =>
      w.db.pg.query(`select public.publish_assignment_results($1)`, [w.assignPublished]),
    );
    const mine = await rows<{ id: string; score: string }>(
      w.studentA1,
      `select id, score from public.assessment_results`,
    );
    expect(mine).toHaveLength(1);
    expect(mine[0]!.id).toBe(w.resA1);
    const other = await rows(
      w.studentA1,
      `select id from public.assessment_results where student_id = $1`,
      [w.stuA2],
    );
    expect(other).toHaveLength(0);
    expect(
      await rows(w.studentA2, `select id from public.assessment_results where student_id = $1`, [
        w.stuA1,
      ]),
    ).toHaveLength(0);
  });

  it('students cannot see draft assignments or unrelated schools', async () => {
    const r = await rows<{ title: string }>(w.studentA1, `select title from public.assignments`);
    expect(r.map((x) => x.title)).toEqual(['Fractions homework']);
  });

  it('students cannot modify grades, publication flags or enrol themselves', async () => {
    // RLS hides the row from UPDATE, so the statement is a no-op rather than an error.
    expect(
      await rows(
        w.studentA1,
        `update public.assessment_results set score = 100 where id = $1 returning id`,
        [w.resA1],
      ),
    ).toHaveLength(0);
    const unchanged = (
      await w.db.pg.query<{ score: string }>(
        `select score from public.assessment_results where id = $1`,
        [w.resA1],
      )
    ).rows[0]!;
    expect(Number(unchanged.score)).toBe(80);
    expect(
      await failsAs(
        w.studentA1,
        `insert into public.assessment_results (school_id, assignment_id, student_id, score, status) values ($1,$2,$3,100,'graded')`,
        [w.schoolA, w.assignPublished, w.stuA1],
      ),
    ).toMatch(/permission denied|row-level/i);
    expect(
      await failsAs(
        w.studentA1,
        `update public.assessment_results set is_published = true where id = $1`,
        [w.resA1],
      ),
    ).toMatch(/permission denied/i);
    expect(
      await failsAs(
        w.studentA1,
        `insert into public.class_enrollments (school_id, class_id, student_id) values ($1,$2,$3)`,
        [w.schoolA, w.classA2, w.stuA1],
      ),
    ).toMatch(/permission denied|row-level/i);
    expect(
      await failsAs(w.studentA1, `update public.students set user_id = $1 where id = $2`, [
        w.studentA2,
        w.stuA1,
      ]),
    ).toMatch(/permission denied/i);
  });

  it('students see only their own attendance', async () => {
    await w.db.asUser(w.teacherA1, async () => {
      for (const [stu, status] of [
        [w.stuA1, 'late'],
        [w.stuA2, 'absent'],
      ] as const) {
        await w.db.pg.query(
          `insert into public.attendance_records (school_id, class_id, student_id, attendance_date, status, recorded_by) values ($1,$2,$3,current_date,$4,$5)`,
          [w.schoolA, w.classA, stu, status, w.teacherA1],
        );
      }
    });
    const r = await rows<{ student_id: string }>(
      w.studentA1,
      `select student_id from public.attendance_records`,
    );
    expect(r.map((x) => x.student_id)).toEqual([w.stuA1]);
    expect(
      await rows(
        w.studentA1,
        `update public.attendance_records set status = 'present' returning id`,
      ),
    ).toHaveLength(0);
    const still = (
      await w.db.pg.query<{ status: string }>(
        `select status from public.attendance_records where student_id = $1`,
        [w.stuA2],
      )
    ).rows[0]!;
    expect(still.status).toBe('absent');
  });

  it('student cannot read other profiles beyond staff in their school', async () => {
    const r = await rows<{ id: string }>(w.studentA1, `select id from public.profiles`);
    const ids = r.map((x) => x.id);
    expect(ids).toContain(w.studentA1);
    expect(ids).toContain(w.teacherA1);
    expect(ids).not.toContain(w.studentA2);
    expect(ids).not.toContain(w.studentB1);
    expect(ids).not.toContain(w.adminB);
  });
});

describe('teacher scoping', () => {
  it('a teacher sees only classes they are assigned to', async () => {
    const t1 = await rows<{ name: string }>(
      w.teacherA1,
      `select name from public.classes order by name`,
    );
    expect(t1.map((c) => c.name)).toEqual(['7A']);
    const t2 = await rows<{ name: string }>(
      w.teacherA2,
      `select name from public.classes order by name`,
    );
    expect(t2.map((c) => c.name)).toEqual(['7B']);
  });

  it("a teacher cannot read or edit another teacher's gradebook", async () => {
    expect(await rows(w.teacherA2, `select id from public.assessment_results`)).toHaveLength(0);
    expect(await rows(w.teacherA2, `select id from public.assignments`)).toHaveLength(0);
    const upd = await rows(
      w.teacherA2,
      `update public.assessment_results set score = 1 where id = $1 returning id`,
      [w.resA1],
    );
    expect(upd).toHaveLength(0);
    expect(
      await failsAs(
        w.teacherA2,
        `insert into public.assignments (school_id, class_subject_id, title, created_by) values ($1,$2,'Hijack',$3)`,
        [w.schoolA, w.csMath, w.teacherA2],
      ),
    ).toMatch(/row-level/i);
    expect(await rows(w.teacherA2, `select id from public.attendance_records`)).toHaveLength(0);
    expect(
      await rows(w.teacherA2, `select id from public.students where id = $1`, [w.stuA1]),
    ).toHaveLength(0);
  });

  it('teachers cannot enrol students they cannot see, nor assign themselves to classes', async () => {
    expect(
      await failsAs(
        w.teacherA2,
        `insert into public.class_enrollments (school_id, class_id, student_id) values ($1,$2,$3)`,
        [w.schoolA, w.classA2, w.stuA1],
      ),
    ).toMatch(/row-level/i);
    expect(
      await failsAs(
        w.teacherA2,
        `insert into public.teacher_assignments (school_id, class_subject_id, teacher_id) values ($1,$2,$3)`,
        [w.schoolA, w.csMath, w.teacherA2],
      ),
    ).toMatch(/row-level/i);
  });

  it('only active teachers of the school can be assigned to a class', async () => {
    const msg = await w.db.asUser(w.adminA, () =>
      w.db.fails(
        `insert into public.teacher_assignments (school_id, class_subject_id, teacher_id) values ($1,$2,$3)`,
        [w.schoolA, w.csMath, w.studentA1],
      ),
    );
    expect(msg).toMatch(/active teacher/i);
  });

  it('school admins see everything in their school', async () => {
    expect((await rows(w.adminA, `select id from public.students`)).length).toBe(4);
    expect((await rows(w.adminA, `select id from public.classes`)).length).toBe(2);
  });
});

describe('platform administrator scope', () => {
  it('can see schools and membership but not academic records', async () => {
    expect((await rows(w.platformAdmin, `select id from public.schools`)).length).toBe(2);
    expect(
      (await rows(w.platformAdmin, `select id from public.school_memberships`)).length,
    ).toBeGreaterThan(0);
    expect(await rows(w.platformAdmin, `select id from public.assessment_results`)).toHaveLength(0);
    expect(await rows(w.platformAdmin, `select id from public.students`)).toHaveLength(0);
    expect(await rows(w.platformAdmin, `select id from public.attendance_records`)).toHaveLength(0);
  });

  it('platform RPCs are refused to everyone else', async () => {
    expect(await failsAs(w.adminA, `select public.platform_overview()`)).toMatch(/Not authorized/);
    expect(
      await failsAs(w.adminA, `select public.platform_add_school_admin($1,'t1@school-a.test')`, [
        w.schoolA,
      ]),
    ).toMatch(/Not authorized/);
    const ov = await rows<{ o: { schools: number } }>(
      w.platformAdmin,
      `select public.platform_overview() as o`,
    );
    expect(ov[0]!.o.schools).toBe(2);
  });

  it('can appoint a school administrator', async () => {
    await w.db.asUser(w.platformAdmin, () =>
      w.db.pg.query(`select public.platform_add_school_admin($1,'t2@school-a.test')`, [w.schoolA]),
    );
    const r = await rows(
      w.adminA,
      `select 1 from public.school_memberships where user_id = $1 and role = 'school_admin'`,
      [w.teacherA2],
    );
    expect(r).toHaveLength(1);
    // restore for later tests
    await w.db.pg.exec(
      `delete from public.school_memberships where user_id = '${w.teacherA2}' and role = 'school_admin'`,
    );
  });
});

describe('invitations', () => {
  it('rejects tokens issued to a different email and unknown tokens with one generic error', async () => {
    const token = await w.db.asUser(
      w.adminA,
      async () =>
        (
          await w.db.pg.query<{ token: string }>(
            `insert into public.school_invitations (school_id, email, role, invited_by) values ($1,'someone.else@x.test','teacher',$2) returning token`,
            [w.schoolA, w.adminA],
          )
        ).rows[0]!.token,
    );
    const m1 = await failsAs(w.teacherA2, `select public.accept_invitation($1)`, [token]);
    const m2 = await failsAs(w.teacherA2, `select public.accept_invitation('deadbeef')`);
    expect(m1).toMatch(/invalid, expired/i);
    expect(m2).toBe(m1);
  });

  it('keeps invitation tokens private from non-admins', async () => {
    expect(await rows(w.studentA1, `select token from public.school_invitations`)).toHaveLength(0);
    expect(await rows(w.teacherA2, `select token from public.school_invitations`)).toHaveLength(0);
  });

  it('a teacher can invite students but not staff', async () => {
    expect(
      await failsAs(
        w.teacherA1,
        `insert into public.school_invitations (school_id, role, invited_by) values ($1,'school_admin',$2)`,
        [w.schoolA, w.teacherA1],
      ),
    ).toMatch(/row-level/i);
    const ok = await rows(
      w.teacherA1,
      `insert into public.school_invitations (school_id, role, invited_by) values ($1,'student',$2) returning id`,
      [w.schoolA, w.teacherA1],
    );
    expect(ok).toHaveLength(1);
  });
});

describe('private RPCs and operations', () => {
  it('rate-limit and dispatch functions are service-role only', async () => {
    expect(await failsAs(w.adminA, `select public.check_rate_limit('k',1,60)`)).toMatch(
      /permission denied/i,
    );
    expect(await failsAs(w.adminA, `select public.dispatch_due_reminders()`)).toMatch(
      /permission denied/i,
    );
    const ok = await w.db.asService(
      async () =>
        (await w.db.pg.query<{ ok: boolean }>(`select public.check_rate_limit('k',2,60) as ok`))
          .rows[0]!.ok,
    );
    expect(ok).toBe(true);
  });

  it('enforces the limit inside the window', async () => {
    const hits = await w.db.asService(async () => {
      const out: boolean[] = [];
      for (let i = 0; i < 4; i++)
        out.push(
          (
            await w.db.pg.query<{ ok: boolean }>(
              `select public.check_rate_limit('burst',3,3600) as ok`,
            )
          ).rows[0]!.ok,
        );
      return out;
    });
    expect(hits).toEqual([true, true, true, false]);
  });

  it('API roles cannot call private helpers directly through RPC schema or read rate_limits', async () => {
    expect(await failsAs(w.adminA, `select * from public.rate_limits`)).toMatch(
      /permission denied/i,
    );
    expect(await w.db.asAnon(() => w.db.fails(`select private.is_active_user()`))).toMatch(
      /permission denied/i,
    );
  });

  it('audit logs are visible to school admins only', async () => {
    expect((await rows(w.adminA, `select id from public.audit_logs`)).length).toBeGreaterThan(0);
    expect(await rows(w.teacherA1, `select id from public.audit_logs`)).toHaveLength(0);
    expect(await rows(w.studentA1, `select id from public.audit_logs`)).toHaveLength(0);
    const sch = await rows(w.adminB, `select id from public.audit_logs where school_id = $1`, [
      w.schoolA,
    ]);
    expect(sch).toHaveLength(0);
    expect(
      await failsAs(w.adminA, `insert into public.audit_logs (action) values ('forged')`),
    ).toMatch(/permission denied/i);
  });
});

describe('storage policies', () => {
  const put = (user: string, bucket: string, name: string) =>
    w.db.asUser(user, () =>
      w.db.fails(`insert into storage.objects (bucket_id, name, owner) values ($1,$2,$3)`, [
        bucket,
        name,
        user,
      ]),
    );
  const insertOk = (user: string, bucket: string, name: string) =>
    w.db.asUser(user, () =>
      w.db.pg.query(`insert into storage.objects (bucket_id, name, owner) values ($1,$2,$3)`, [
        bucket,
        name,
        user,
      ]),
    );

  it('buckets are private with size and mime limits', async () => {
    const b = (
      await w.db.pg.query<{ id: string; public: boolean; file_size_limit: number }>(
        `select id, public, file_size_limit from storage.buckets order by id`,
      )
    ).rows;
    expect(b.map((x) => x.id)).toEqual(['assignment-attachments', 'avatars', 'reports']);
    expect(b.every((x) => x.public === false && Number(x.file_size_limit) > 0)).toBe(true);
  });

  it('only the owner may write their avatar; strangers cannot read it across schools', async () => {
    await insertOk(w.teacherA1, 'avatars', `users/${w.teacherA1}/me.png`);
    expect(await put(w.teacherA2, 'avatars', `users/${w.teacherA1}/hijack.png`)).toMatch(
      /row-level/i,
    );
    const visibleToStudent = await rows(
      w.studentA1,
      `select name from storage.objects where bucket_id = 'avatars'`,
    );
    expect(visibleToStudent).toHaveLength(1); // staff avatar in the student's school
    expect(
      await rows(w.studentB1, `select name from storage.objects where bucket_id = 'avatars'`),
    ).toHaveLength(0);
  });

  it('assignment attachments follow assignment visibility', async () => {
    const path = `${w.schoolA}/${w.assignPublished}/worksheet.pdf`;
    const draftPath = `${w.schoolA}/${w.assignDraft}/answers.pdf`;
    await insertOk(w.teacherA1, 'assignment-attachments', path);
    await insertOk(w.teacherA1, 'assignment-attachments', draftPath);
    expect(
      await put(
        w.teacherA2,
        'assignment-attachments',
        `${w.schoolA}/${w.assignPublished}/evil.pdf`,
      ),
    ).toMatch(/row-level/i);
    expect(
      await put(
        w.studentA1,
        'assignment-attachments',
        `${w.schoolA}/${w.assignPublished}/evil.pdf`,
      ),
    ).toMatch(/row-level/i);
    const s1 = await rows<{ name: string }>(
      w.studentA1,
      `select name from storage.objects where bucket_id = 'assignment-attachments'`,
    );
    expect(s1.map((r) => r.name)).toEqual([path]); // draft attachment hidden
    expect(
      await rows(
        w.studentB1,
        `select name from storage.objects where bucket_id = 'assignment-attachments'`,
      ),
    ).toHaveLength(0);
    expect(
      await rows(
        w.teacherA2,
        `select name from storage.objects where bucket_id = 'assignment-attachments'`,
      ),
    ).toHaveLength(0);
  });

  it('report files are owner-only (admins may read)', async () => {
    await insertOk(w.teacherA1, 'reports', `${w.schoolA}/${w.teacherA1}/class.pdf`);
    expect(await put(w.teacherA2, 'reports', `${w.schoolA}/${w.teacherA1}/forged.pdf`)).toMatch(
      /row-level/i,
    );
    expect(
      await rows(w.teacherA2, `select name from storage.objects where bucket_id = 'reports'`),
    ).toHaveLength(0);
    expect(
      await rows(w.adminA, `select name from storage.objects where bucket_id = 'reports'`),
    ).toHaveLength(1);
    expect(
      await rows(w.studentA1, `select name from storage.objects where bucket_id = 'reports'`),
    ).toHaveLength(0);
  });

  it('malformed paths are rejected rather than crashing the policy', async () => {
    expect(
      await put(w.teacherA1, 'assignment-attachments', `not-a-uuid/also-bad/file.pdf`),
    ).toMatch(/row-level/i);
    expect(await put(w.teacherA1, 'assignment-attachments', `flatfile.pdf`)).toMatch(/row-level/i);
  });
});
