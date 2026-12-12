import { createTestDb, type TestDb } from './db';

export interface World {
  db: TestDb;
  // users (auth/profile ids)
  platformAdmin: string;
  adminA: string;
  teacherA1: string; // assigned to class 7A / Maths
  teacherA2: string; // assigned to class 7B / English only
  studentA1: string; // account, enrolled in 7A
  studentA2: string; // account, enrolled in 7A
  adminB: string;
  studentB1: string;
  unverified: string;
  // ids
  schoolA: string;
  schoolB: string;
  yearA: string;
  termA: string;
  classA: string; // 7A
  classA2: string; // 7B
  mathId: string;
  englishId: string;
  csMath: string; // 7A + Maths
  csEnglish: string; // 7B + English
  stuA1: string; // students.id rows
  stuA2: string;
  stuA3: string; // roster-only (no account)
  stuA4: string; // in 7B
  stuB1: string;
  catHomework: string;
  assignPublished: string; // published assignment; results for A1/A2
  assignDraft: string;
  resA1: string;
  resA2: string;
}

const one = async <T>(db: TestDb, sql: string, params: unknown[] = []) =>
  (await db.pg.query<T>(sql, params)).rows[0]!;

export async function buildWorld(): Promise<World> {
  const db = await createTestDb();
  const { pg, createUser, asUser } = db;

  const platformAdmin = await createUser({ email: 'root@gradepilot.test', name: 'Root' });
  await pg.exec(
    `update public.profiles set is_platform_admin = true where id = '${platformAdmin}'`,
  );
  const adminA = await createUser({ email: 'admin.a@school-a.test', intent: 'school_admin' });
  const teacherA1 = await createUser({ email: 't1@school-a.test' });
  const teacherA2 = await createUser({ email: 't2@school-a.test' });
  const studentA1 = await createUser({ email: 's1@school-a.test', intent: 'student' });
  const studentA2 = await createUser({ email: 's2@school-a.test', intent: 'student' });
  const adminB = await createUser({ email: 'admin.b@school-b.test', intent: 'school_admin' });
  const studentB1 = await createUser({ email: 's1@school-b.test', intent: 'student' });
  const unverified = await createUser({ email: 'nobody@school-a.test', verified: false });

  const q = async <T>(user: string, sql: string, params: unknown[] = []) =>
    asUser(user, () => one<T>(db, sql, params));

  // ---- School A
  const schoolA = (
    await q<{ id: string }>(
      adminA,
      `select public.create_school('Alpha Academy','school','UTC','office@alpha.test','US','2026/27','2026-09-01','2027-06-30') as id`,
    )
  ).id;
  const yearA = (
    await one<{ id: string }>(db, `select id from public.academic_years where school_id = $1`, [
      schoolA,
    ])
  ).id;
  const termA = (
    await one<{ id: string }>(
      db,
      `select id from public.academic_terms where academic_year_id = $1 and name = 'Term 1'`,
      [yearA],
    )
  ).id;

  const invite = async (
    admin: string,
    email: string,
    role: string,
    studentId: string | null = null,
  ) =>
    (
      await q<{ token: string }>(
        admin,
        `insert into public.school_invitations (school_id, email, role, student_id, invited_by) values ($1,$2,$3,$4,$5) returning token`,
        [schoolA, email, role, studentId, admin],
      )
    ).token;

  for (const [user, email] of [
    [teacherA1, 't1@school-a.test'],
    [teacherA2, 't2@school-a.test'],
  ] as const) {
    const token = await invite(adminA, email, 'teacher');
    await q(user, `select public.accept_invitation($1)`, [token]);
  }

  const mathId = (
    await q<{ id: string }>(
      adminA,
      `insert into public.subjects (school_id, name, code) values ($1,'Mathematics','MATH') returning id`,
      [schoolA],
    )
  ).id;
  const englishId = (
    await q<{ id: string }>(
      adminA,
      `insert into public.subjects (school_id, name, code) values ($1,'English','ENG') returning id`,
      [schoolA],
    )
  ).id;
  const classA = (
    await q<{ id: string }>(
      adminA,
      `insert into public.classes (school_id, academic_year_id, name, grade_level) values ($1,$2,'7A','7') returning id`,
      [schoolA, yearA],
    )
  ).id;
  const classA2 = (
    await q<{ id: string }>(
      adminA,
      `insert into public.classes (school_id, academic_year_id, name, grade_level) values ($1,$2,'7B','7') returning id`,
      [schoolA, yearA],
    )
  ).id;
  const csMath = (
    await q<{ id: string }>(adminA, `select public.assign_subject_to_class($1,$2,$3) as id`, [
      classA,
      mathId,
      teacherA1,
    ])
  ).id;
  const csEnglish = (
    await q<{ id: string }>(adminA, `select public.assign_subject_to_class($1,$2,$3) as id`, [
      classA2,
      englishId,
      teacherA2,
    ])
  ).id;
  const catHomework = (
    await one<{ id: string }>(
      db,
      `select id from public.grading_categories where class_subject_id = $1 and name = 'Homework'`,
      [csMath],
    )
  ).id;

  const mkStudent = async (name: string, number: string) =>
    (
      await q<{ id: string }>(
        adminA,
        `insert into public.students (school_id, full_name, student_number, created_by) values ($1,$2,$3,$4) returning id`,
        [schoolA, name, number, adminA],
      )
    ).id;
  const stuA1 = await mkStudent('Alice Almond', 'A-001');
  const stuA2 = await mkStudent('Ben Birch', 'A-002');
  const stuA3 = await mkStudent('Cleo Cedar', 'A-003');
  const stuA4 = await mkStudent('Dan Dogwood', 'A-004');
  for (const [cls, stu] of [
    [classA, stuA1],
    [classA, stuA2],
    [classA, stuA3],
    [classA2, stuA4],
  ] as const) {
    await q(
      adminA,
      `insert into public.class_enrollments (school_id, class_id, student_id, created_by) values ($1,$2,$3,$4)`,
      [schoolA, cls, stu, adminA],
    );
  }
  for (const [user, email, stu] of [
    [studentA1, 's1@school-a.test', stuA1],
    [studentA2, 's2@school-a.test', stuA2],
  ] as const) {
    const token = await invite(adminA, email, 'student', stu);
    await q(user, `select public.accept_invitation($1)`, [token]);
  }

  // ---- School B
  const schoolB = (
    await q<{ id: string }>(
      adminB,
      `select public.create_school('Beta School','school','UTC',null,null,'2026/27','2026-09-01','2027-06-30') as id`,
    )
  ).id;
  const stuB1 = (
    await q<{ id: string }>(
      adminB,
      `insert into public.students (school_id, full_name, student_number, created_by) values ($1,'Bea Beech','B-001',$2) returning id`,
      [schoolB, adminB],
    )
  ).id;
  const tokenB = (
    await q<{ token: string }>(
      adminB,
      `insert into public.school_invitations (school_id, email, role, student_id, invited_by) values ($1,'s1@school-b.test','student',$2,$3) returning token`,
      [schoolB, stuB1, adminB],
    )
  ).token;
  await q(studentB1, `select public.accept_invitation($1)`, [tokenB]);

  // ---- Assignments & results (teacher A1 owns Maths 7A)
  const assignPublished = (
    await q<{ id: string }>(
      teacherA1,
      `insert into public.assignments (school_id, class_subject_id, term_id, category_id, title, due_at, max_points, status, created_by) values ($1,$2,$3,$4,'Fractions homework', now() + interval '3 days', 100,'published',$5) returning id`,
      [schoolA, csMath, termA, catHomework, teacherA1],
    )
  ).id;
  const assignDraft = (
    await q<{ id: string }>(
      teacherA1,
      `insert into public.assignments (school_id, class_subject_id, term_id, category_id, title, max_points, status, created_by) values ($1,$2,$3,$4,'Secret quiz', 50,'draft',$5) returning id`,
      [schoolA, csMath, termA, catHomework, teacherA1],
    )
  ).id;
  const resA1 = (
    await q<{ id: string }>(
      teacherA1,
      `insert into public.assessment_results (school_id, assignment_id, student_id, score, status) values ($1,$2,$3,80,'graded') returning id`,
      [schoolA, assignPublished, stuA1],
    )
  ).id;
  const resA2 = (
    await q<{ id: string }>(
      teacherA1,
      `insert into public.assessment_results (school_id, assignment_id, student_id, score, status) values ($1,$2,$3,60,'graded') returning id`,
      [schoolA, assignPublished, stuA2],
    )
  ).id;

  return {
    db,
    platformAdmin,
    adminA,
    teacherA1,
    teacherA2,
    studentA1,
    studentA2,
    adminB,
    studentB1,
    unverified,
    schoolA,
    schoolB,
    yearA,
    termA,
    classA,
    classA2,
    mathId,
    englishId,
    csMath,
    csEnglish,
    stuA1,
    stuA2,
    stuA3,
    stuA4,
    stuB1,
    catHomework,
    assignPublished,
    assignDraft,
    resA1,
    resA2,
  };
}
