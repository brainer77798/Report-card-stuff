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
const sys = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  (await w.db.pg.query<T>(sql, params)).rows;

describe('class subjects and grading categories', () => {
  it('assign_subject_to_class seeds the default weighted categories (20/20/30/30)', async () => {
    const cats = await rows<{ name: string; weight: string }>(
      w.teacherA1,
      `select name, weight from public.grading_categories where class_subject_id = $1 order by sort_order`,
      [w.csMath],
    );
    expect(cats.map((c) => [c.name, Number(c.weight)])).toEqual([
      ['Homework', 20],
      ['Quizzes', 20],
      ['Tests', 30],
      ['Exams', 30],
    ]);
  });

  it('replace_grading_categories requires weights totalling 100 and bumps the config version', async () => {
    const before = (
      await sys<{ v: number }>(
        `select grading_config_version as v from public.class_subjects where id = $1`,
        [w.csMath],
      )
    )[0]!.v;
    const cats = await rows<{ id: string; name: string }>(
      w.teacherA1,
      `select id, name from public.grading_categories where class_subject_id = $1 order by sort_order`,
      [w.csMath],
    );
    const bad = JSON.stringify(cats.map((c) => ({ id: c.id, name: c.name, weight: 30 })));
    expect(
      await failsAs(w.teacherA1, `select public.replace_grading_categories($1, $2::jsonb)`, [
        w.csMath,
        bad,
      ]),
    ).toMatch(/must total 100/);
    const good = JSON.stringify([
      { id: cats[0]!.id, name: 'Homework', weight: 10 },
      { id: cats[1]!.id, name: 'Quizzes', weight: 20 },
      { id: cats[2]!.id, name: 'Tests', weight: 30 },
      { id: cats[3]!.id, name: 'Exams', weight: 40 },
    ]);
    await w.db.asUser(w.teacherA1, () =>
      w.db.pg.query(`select public.replace_grading_categories($1, $2::jsonb)`, [w.csMath, good]),
    );
    const after = (
      await sys<{ v: number }>(
        `select grading_config_version as v from public.class_subjects where id = $1`,
        [w.csMath],
      )
    )[0]!.v;
    expect(after).toBeGreaterThan(before);
  });

  it('refuses to drop a category that still has assignments', async () => {
    const cats = await rows<{ id: string; name: string }>(
      w.teacherA1,
      `select id, name from public.grading_categories where class_subject_id = $1 and name <> 'Homework' order by sort_order`,
      [w.csMath],
    );
    const payload = JSON.stringify([
      { id: cats[0]!.id, name: cats[0]!.name, weight: 50 },
      { id: cats[1]!.id, name: cats[1]!.name, weight: 50 },
    ]);
    expect(
      await failsAs(w.teacherA1, `select public.replace_grading_categories($1, $2::jsonb)`, [
        w.csMath,
        payload,
      ]),
    ).toMatch(/still has assignments/);
  });

  it('an unrelated teacher cannot change the category weights', async () => {
    const out = await rows(
      w.teacherA2,
      `update public.grading_categories set weight = 99 where class_subject_id = $1 returning id`,
      [w.csMath],
    );
    expect(out).toHaveLength(0);
  });
});

describe('score validation, history and corrections', () => {
  it('rejects scores above the maximum unless extra credit is enabled', async () => {
    expect(
      await failsAs(w.teacherA1, `update public.assessment_results set score = 101 where id = $1`, [
        w.resA1,
      ]),
    ).toMatch(/exceeds the maximum/);
    expect(
      await failsAs(w.teacherA1, `update public.assessment_results set score = -1 where id = $1`, [
        w.resA1,
      ]),
    ).toMatch(/check constraint|violates/i);
    await w.db.asUser(w.teacherA1, async () => {
      await w.db.pg.query(`update public.assignments set allow_extra_credit = true where id = $1`, [
        w.assignPublished,
      ]);
      await w.db.pg.query(`update public.assessment_results set score = 105 where id = $1`, [
        w.resA1,
      ]);
      await w.db.pg.query(`update public.assessment_results set score = 80 where id = $1`, [
        w.resA1,
      ]);
      await w.db.pg.query(
        `update public.assignments set allow_extra_credit = false where id = $1`,
        [w.assignPublished],
      );
    });
  });

  it('records who changed which grade, with history entries', async () => {
    const hist = await rows<{ change_type: string; new_score: string; changed_by: string }>(
      w.teacherA1,
      `select change_type, new_score, changed_by from public.grade_history where result_id = $1 order by id`,
      [w.resA1],
    );
    expect(hist[0]!.change_type).toBe('created');
    expect(hist.every((h) => h.changed_by === w.teacherA1)).toBe(true);
    expect(hist.length).toBeGreaterThanOrEqual(3);
    expect(await rows(w.studentA1, `select * from public.grade_history`)).toHaveLength(0);
    expect(await rows(w.teacherA2, `select * from public.grade_history`)).toHaveLength(0);
    const r = (
      await sys<{ graded_by: string }>(
        `select graded_by from public.assessment_results where id = $1`,
        [w.resA1],
      )
    )[0]!;
    expect(r.graded_by).toBe(w.teacherA1);
  });

  it('publishes results, snapshots the config, and notifies enrolled students with accounts', async () => {
    const res = await w.db.asUser(
      w.teacherA1,
      async () =>
        (
          await w.db.pg.query<{ r: { published: number; publication_id: string } }>(
            `select public.publish_assignment_results($1) as r`,
            [w.assignPublished],
          )
        ).rows[0]!.r,
    );
    expect(res.published).toBe(2);
    const pub = (
      await sys<{
        config_snapshot: {
          calc_version: number;
          categories: { name: string; weight: number }[];
          scale: unknown[];
        };
      }>(`select config_snapshot from public.grade_publications where id = $1`, [
        res.publication_id,
      ])
    )[0]!;
    expect(pub.config_snapshot.categories.map((c) => [c.name, c.weight])).toEqual([
      ['Homework', 10],
      ['Quizzes', 20],
      ['Tests', 30],
      ['Exams', 40],
    ]);
    expect(pub.config_snapshot.scale.length).toBe(13);
    const n = await rows<{ title: string }>(
      w.studentA1,
      `select title from public.notifications where type = 'grade'`,
    );
    expect(n.map((x) => x.title)).toContain('Grade published: Fractions homework');
    expect(
      await rows(w.studentA2, `select 1 from public.notifications where user_id = $1`, [
        w.studentA1,
      ]),
    ).toHaveLength(0);
  });

  it('blocks silent edits to published grades but allows documented corrections', async () => {
    expect(
      await failsAs(w.teacherA1, `update public.assessment_results set score = 95 where id = $1`, [
        w.resA1,
      ]),
    ).toMatch(/documented correction/);
    expect(
      await failsAs(w.teacherA1, `select public.correct_grade($1, 95, 'graded', false, '')`, [
        w.resA1,
      ]),
    ).toMatch(/reason is required/);
    expect(
      await failsAs(
        w.teacherA2,
        `select public.correct_grade($1, 95, 'graded', false, 'grading error')`,
        [w.resA1],
      ),
    ).toMatch(/Not authorized/);
    await w.db.asUser(w.teacherA1, () =>
      w.db.pg.query(
        `select public.correct_grade($1, 85, 'graded', false, 'Marked question 4 wrongly')`,
        [w.resA1],
      ),
    );
    const last = (
      await rows<{ change_type: string; old_score: string; new_score: string; reason: string }>(
        w.teacherA1,
        `select change_type, old_score, new_score, reason from public.grade_history where result_id = $1 order by id desc limit 1`,
        [w.resA1],
      )
    )[0]!;
    expect(last).toMatchObject({ change_type: 'correction', reason: 'Marked question 4 wrongly' });
    expect([Number(last.old_score), Number(last.new_score)]).toEqual([80, 85]);
    const s = await rows<{ score: string }>(
      w.studentA1,
      `select score from public.assessment_results`,
    );
    expect(Number(s[0]!.score)).toBe(85);
    const note = await rows<{ title: string }>(
      w.studentA1,
      `select title from public.notifications where title like 'Grade corrected%'`,
    );
    expect(note).toHaveLength(1);
  });

  it('keeps max_points locked once grades are published', async () => {
    expect(
      await failsAs(w.teacherA1, `update public.assignments set max_points = 10 where id = $1`, [
        w.assignPublished,
      ]),
    ).toMatch(/cannot change after grades were published/);
  });

  it('unpublishing hides results from the student again and revokes the publication', async () => {
    await w.db.asUser(w.teacherA1, () =>
      w.db.pg.query(`select public.unpublish_assignment_results($1)`, [w.assignPublished]),
    );
    expect(await rows(w.studentA1, `select 1 from public.assessment_results`)).toHaveLength(0);
    const open = await sys(
      `select 1 from public.grade_publications where assignment_id = $1 and revoked_at is null`,
      [w.assignPublished],
    );
    expect(open).toHaveLength(0);
    // republish for the following tests
    await w.db.asUser(w.teacherA1, () =>
      w.db.pg.query(`select public.publish_assignment_results($1)`, [w.assignPublished]),
    );
  });

  it('cannot publish grades for an unpublished assignment or when nothing is graded', async () => {
    expect(
      await failsAs(w.teacherA1, `select public.publish_assignment_results($1)`, [w.assignDraft]),
    ).toMatch(/Publish the assignment first|before publishing its grades/);
    expect(
      await failsAs(w.teacherA2, `select public.publish_assignment_results($1)`, [
        w.assignPublished,
      ]),
    ).toMatch(/Not authorized/);
    expect(
      await failsAs(w.teacherA1, `select public.publish_assignment_results($1)`, [
        w.assignPublished,
      ]),
    ).toMatch(/no graded results/);
  });
});

describe('feedback comments', () => {
  it('students only see comments flagged as visible, on their own published results', async () => {
    await w.db.asUser(w.teacherA1, async () => {
      await w.db.pg.query(
        `insert into public.grade_comments (school_id, result_id, author_id, body, visible_to_student) values ($1,$2,$3,'Great work on fractions',true)`,
        [w.schoolA, w.resA1, w.teacherA1],
      );
      await w.db.pg.query(
        `insert into public.grade_comments (school_id, result_id, author_id, body, visible_to_student) values ($1,$2,$3,'Internal: watch for plagiarism',false)`,
        [w.schoolA, w.resA1, w.teacherA1],
      );
    });
    const mine = await rows<{ body: string }>(
      w.studentA1,
      `select body from public.grade_comments`,
    );
    expect(mine.map((c) => c.body)).toEqual(['Great work on fractions']);
    expect(await rows(w.studentA2, `select body from public.grade_comments`)).toHaveLength(0);
    expect((await rows(w.teacherA1, `select body from public.grade_comments`)).length).toBe(2);
    expect(
      (await rows(w.studentA1, `select title from public.notifications where type = 'feedback'`))
        .length,
    ).toBe(1);
    expect(
      await failsAs(
        w.studentA1,
        `insert into public.grade_comments (school_id, result_id, author_id, body) values ($1,$2,$3,'self praise')`,
        [w.schoolA, w.resA1, w.studentA1],
      ),
    ).toMatch(/row-level/);
  });
});

describe('term grade publication', () => {
  it('stores per-student snapshots; students see only their own; republishing supersedes', async () => {
    const grades = JSON.stringify([
      {
        student_id: w.stuA1,
        percentage: 85,
        letter: 'B',
        gpa_points: 3.0,
        breakdown: [{ category: 'Homework', percent: 85 }],
      },
      { student_id: w.stuA2, percentage: 60, letter: 'D-', gpa_points: 0.7, breakdown: [] },
      { student_id: w.stuB1, percentage: 99, letter: 'A+', gpa_points: 4, breakdown: [] }, // not enrolled in this class: ignored
    ]);
    const out = await w.db.asUser(
      w.teacherA1,
      async () =>
        (
          await w.db.pg.query<{ r: { version: number; students: number } }>(
            `select public.publish_term_grades($1,$2,$3::jsonb,'T1 final') as r`,
            [w.csMath, w.termA, grades],
          )
        ).rows[0]!.r,
    );
    expect(out).toMatchObject({ version: 1, students: 2 });
    const mine = await rows<{ letter: string; student_id: string }>(
      w.studentA1,
      `select letter, student_id from public.term_grades`,
    );
    expect(mine).toEqual([{ letter: 'B', student_id: w.stuA1 }]);
    expect(await rows(w.studentB1, `select 1 from public.term_grades`)).toHaveLength(0);

    await w.db.asUser(w.teacherA1, () =>
      w.db.pg.query(`select public.publish_term_grades($1,$2,$3::jsonb)`, [
        w.csMath,
        w.termA,
        JSON.stringify([{ student_id: w.stuA1, percentage: 90, letter: 'A-', gpa_points: 3.7 }]),
      ]),
    );
    const after = await rows<{ letter: string }>(
      w.studentA1,
      `select letter from public.term_grades`,
    );
    expect(after.map((r) => r.letter)).toEqual(['A-']); // old publication revoked, so only the latest is visible
    expect(await rows(w.studentA2, `select 1 from public.term_grades`)).toHaveLength(0);
  });

  it('later config changes do not touch the stored snapshot', async () => {
    const before = (
      await sys<{ config_snapshot: { categories: { weight: number }[] } }>(
        `select config_snapshot from public.grade_publications where kind = 'term' and version = 1`,
      )
    )[0]!;
    await w.db.asUser(w.teacherA1, () =>
      w.db.pg.query(
        `update public.grading_categories set weight = weight where class_subject_id = $1 and name = 'Homework'`,
        [w.csMath],
      ),
    );
    await w.db.asUser(w.teacherA1, () =>
      w.db.pg.query(`update public.class_subjects set rounding_precision = 0 where id = $1`, [
        w.csMath,
      ]),
    );
    const after = (
      await sys<{
        config_snapshot: { categories: { weight: number }[]; rounding_precision: number };
      }>(
        `select config_snapshot from public.grade_publications where kind = 'term' and version = 1`,
      )
    )[0]!;
    expect(after.config_snapshot).toEqual(before.config_snapshot);
    expect(after.config_snapshot.rounding_precision).toBe(2);
  });

  it('rejects term publication by non-managers', async () => {
    expect(
      await failsAs(
        w.teacherA2,
        `select public.publish_term_grades($1,$2,'[{"student_id":"${w.stuA1}","percentage":1}]'::jsonb)`,
        [w.csMath, w.termA],
      ),
    ).toMatch(/Not authorized/);
  });
});

describe('student progress', () => {
  it('lets enrolled students track progress without touching grades', async () => {
    const draftless = await failsAs(
      w.studentA1,
      `select public.student_set_progress($1,'in_progress')`,
      [w.assignDraft],
    );
    expect(draftless).toMatch(/Assignment not found/);
    await w.db.asUser(w.studentA1, () =>
      w.db.pg.query(`select public.student_set_progress($1,'in_progress')`, [w.assignPublished]),
    );
    const p = await rows<{ assignment_id: string; progress: string }>(
      w.studentA1,
      `select * from public.my_assignment_progress()`,
    );
    expect(p).toEqual(
      [{ assignment_id: w.assignPublished, progress: 'in_progress', submitted_at: null }].map((x) =>
        expect.objectContaining({ assignment_id: x.assignment_id, progress: x.progress }),
      ),
    );
    expect(
      await failsAs(w.studentA1, `select public.student_set_progress($1,'submitted')`, [
        w.assignPublished,
      ]),
    ).toMatch(/not enabled/);
    expect(
      await failsAs(w.studentB1, `select public.student_set_progress($1,'completed')`, [
        w.assignPublished,
      ]),
    ).toMatch(/Not authorized/);
    const score = (
      await sys<{ score: string }>(`select score from public.assessment_results where id = $1`, [
        w.resA1,
      ])
    )[0]!;
    expect(Number(score.score)).toBe(85);
  });

  it('creates progress-only rows without polluting grade history', async () => {
    const before = (
      await sys<{ n: number }>(`select count(*)::int as n from public.grade_history`)
    )[0]!.n;
    await w.db.asUser(w.studentA1, () =>
      w.db.pg.query(`select public.student_set_progress($1,'completed')`, [w.assignPublished]),
    );
    const after = (
      await sys<{ n: number }>(`select count(*)::int as n from public.grade_history`)
    )[0]!.n;
    expect(after).toBe(before);
  });
});

describe('notifications', () => {
  it('are private to their owner and honour preferences', async () => {
    await w.db.asUser(w.studentA2, () =>
      w.db.pg.query(
        `update public.notification_preferences set assignments = false where user_id = $1`,
        [w.studentA2],
      ),
    );
    const a = await w.db.asUser(
      w.teacherA1,
      async () =>
        (
          await w.db.pg.query<{ id: string }>(
            `insert into public.assignments (school_id, class_subject_id, title, max_points, status, created_by) values ($1,$2,'Pop quiz',20,'published',$3) returning id`,
            [w.schoolA, w.csMath, w.teacherA1],
          )
        ).rows[0]!.id,
    );
    expect(a).toBeTruthy();
    const s1 = await rows<{ title: string }>(
      w.studentA1,
      `select title from public.notifications where type = 'assignment'`,
    );
    const s2 = await rows<{ title: string }>(
      w.studentA2,
      `select title from public.notifications where type = 'assignment' and title like '%Pop quiz'`,
    );
    expect(s1.map((n) => n.title)).toContain('New assignment: Pop quiz');
    expect(s2).toHaveLength(0);
    expect(await rows(w.teacherA2, `select 1 from public.notifications`)).toHaveLength(0);
    expect(
      await failsAs(
        w.studentA1,
        `insert into public.notifications (user_id, type, title) values ($1,'system','spoof')`,
        [w.studentA1],
      ),
    ).toMatch(/permission denied/);
  });

  it('lets users mark their own notifications read but nothing else', async () => {
    const mine = await rows<{ id: string }>(
      w.studentA1,
      `update public.notifications set is_read = true, read_at = now() returning id`,
    );
    expect(mine.length).toBeGreaterThan(0);
    expect(await failsAs(w.studentA1, `update public.notifications set title = 'edited'`)).toMatch(
      /permission denied/,
    );
  });

  it('announcements reach only the intended class', async () => {
    const n = await w.db.asUser(
      w.teacherA1,
      async () =>
        (
          await w.db.pg.query<{ n: number }>(
            `select public.send_announcement($1,$2,'Field trip','Bring a coat') as n`,
            [w.schoolA, w.classA],
          )
        ).rows[0]!.n,
    );
    expect(n).toBe(2);
    expect(
      (await rows(w.studentA1, `select 1 from public.notifications where type = 'announcement'`))
        .length,
    ).toBe(1);
    expect(
      await failsAs(w.teacherA2, `select public.send_announcement($1,$2,'x','y')`, [
        w.schoolA,
        w.classA,
      ]),
    ).toMatch(/Not authorized/);
    expect(
      await failsAs(w.teacherA1, `select public.send_announcement($1,null,'x','y')`, [w.schoolA]),
    ).toMatch(/Not authorized/);
  });

  it('dispatch_due_reminders turns due reminders into notifications once', async () => {
    const ev = await w.db.asUser(
      w.teacherA1,
      async () =>
        (
          await w.db.pg.query<{ id: string }>(
            `insert into public.planner_events (school_id, created_by, title, starts_at, ends_at, category) values ($1,$2,'Parent meeting', now() + interval '2 hours', now() + interval '3 hours','reminder') returning id`,
            [w.schoolA, w.teacherA1],
          )
        ).rows[0]!.id,
    );
    await w.db.asUser(w.teacherA1, () =>
      w.db.pg.query(
        `insert into public.planner_reminders (school_id, event_id, user_id, remind_at) values ($1,$2,$3, now() - interval '1 minute')`,
        [w.schoolA, ev, w.teacherA1],
      ),
    );
    const first = await w.db.asService(
      async () =>
        (await w.db.pg.query<{ n: number }>(`select public.dispatch_due_reminders() as n`)).rows[0]!
          .n,
    );
    expect(first).toBeGreaterThanOrEqual(1);
    expect(
      (await rows(w.teacherA1, `select 1 from public.notifications where type = 'reminder'`))
        .length,
    ).toBe(1);
    await w.db.asService(() => w.db.pg.query(`select public.dispatch_due_reminders()`));
    expect(
      (await rows(w.teacherA1, `select 1 from public.notifications where type = 'reminder'`))
        .length,
    ).toBe(1);
  });
});

describe('planner visibility', () => {
  it('private events stay private; class events reach enrolled students; students cannot publish wider', async () => {
    await w.db.asUser(w.teacherA1, async () => {
      await w.db.pg.query(
        `insert into public.planner_events (school_id, created_by, title, starts_at, ends_at, category, visibility) values ($1,$2,'Marking day', now(), now() + interval '1 hour','reminder','private')`,
        [w.schoolA, w.teacherA1],
      );
      await w.db.pg.query(
        `insert into public.planner_events (school_id, created_by, title, starts_at, ends_at, category, visibility, class_id) values ($1,$2,'Maths exam', now() + interval '7 days', now() + interval '7 days 2 hours','exam','class',$3)`,
        [w.schoolA, w.teacherA1, w.classA],
      );
    });
    const s1 = (
      await rows<{ title: string }>(w.studentA1, `select title from public.planner_events`)
    ).map((e) => e.title);
    expect(s1).toContain('Maths exam');
    expect(s1).not.toContain('Marking day');
    expect(
      await rows(w.teacherA2, `select 1 from public.planner_events where title = 'Maths exam'`),
    ).toHaveLength(0);
    expect(await rows(w.studentB1, `select 1 from public.planner_events`)).toHaveLength(0);
    expect(
      await failsAs(
        w.studentA1,
        `insert into public.planner_events (school_id, created_by, title, starts_at, ends_at, visibility) values ($1,$2,'Fake school event', now(), now(),'school')`,
        [w.schoolA, w.studentA1],
      ),
    ).toMatch(/row-level/);
    expect(
      await failsAs(
        w.teacherA2,
        `insert into public.planner_events (school_id, created_by, title, starts_at, ends_at, visibility, class_id) values ($1,$2,'Hijack', now(), now(),'class',$3)`,
        [w.schoolA, w.teacherA2, w.classA],
      ),
    ).toMatch(/row-level/);
    const own = await rows(
      w.studentA1,
      `insert into public.planner_events (school_id, created_by, title, starts_at, ends_at, category) values ($1,$2,'Study maths', now(), now() + interval '1 hour','study') returning id`,
      [w.schoolA, w.studentA1],
    );
    expect(own).toHaveLength(1);
  });

  it('rejects events that end before they start', async () => {
    expect(
      await failsAs(
        w.teacherA1,
        `insert into public.planner_events (school_id, created_by, title, starts_at, ends_at) values ($1,$2,'Backwards', now(), now() - interval '1 hour')`,
        [w.schoolA, w.teacherA1],
      ),
    ).toMatch(/check constraint|violates/i);
  });

  it('school admins can post school-wide events that every member sees', async () => {
    await w.db.asUser(w.adminA, () =>
      w.db.pg.query(
        `insert into public.planner_events (school_id, created_by, title, starts_at, ends_at, category, visibility, all_day) values ($1,$2,'Sports day', now() + interval '10 days', now() + interval '10 days','school_event','school', true)`,
        [w.schoolA, w.adminA],
      ),
    );
    expect(
      (await rows(w.studentA2, `select 1 from public.planner_events where title = 'Sports day'`))
        .length,
    ).toBe(1);
    expect(
      await rows(w.studentB1, `select 1 from public.planner_events where title = 'Sports day'`),
    ).toHaveLength(0);
  });
});

describe('assignments lifecycle', () => {
  it('only drafts can be deleted; non-owners cannot touch them', async () => {
    expect(
      await rows(w.teacherA1, `delete from public.assignments where id = $1 returning id`, [
        w.assignPublished,
      ]),
    ).toHaveLength(0);
    expect(
      await rows(w.teacherA1, `delete from public.assignments where id = $1 returning id`, [
        w.assignDraft,
      ]),
    ).toHaveLength(1);
  });

  it('rejects categories from another class subject', async () => {
    const otherCat = (
      await sys<{ id: string }>(
        `select id from public.grading_categories where class_subject_id = $1 limit 1`,
        [w.csEnglish],
      )
    )[0]!.id;
    expect(
      await failsAs(
        w.teacherA1,
        `insert into public.assignments (school_id, class_subject_id, category_id, title, created_by) values ($1,$2,$3,'Bad cat',$4)`,
        [w.schoolA, w.csMath, otherCat, w.teacherA1],
      ),
    ).toMatch(/does not belong|foreign key/i);
  });

  it('only enrolled students can receive results', async () => {
    expect(
      await failsAs(
        w.teacherA1,
        `insert into public.assessment_results (school_id, assignment_id, student_id, score, status) values ($1,$2,$3,10,'graded')`,
        [w.schoolA, w.assignPublished, w.stuA4],
      ),
    ).toMatch(/row-level/);
  });
});

describe('analytics RPCs respect row-level security', () => {
  it('teachers aggregate their own gradebook only', async () => {
    const dist = await rows<{ bucket: string; results: string }>(
      w.teacherA1,
      `select * from public.analytics_grade_distribution($1)`,
      [w.schoolA],
    );
    expect(dist).toHaveLength(6);
    expect(dist.reduce((a, b) => a + Number(b.results), 0)).toBe(2);
    const other = await rows<{ results: string }>(
      w.teacherA2,
      `select * from public.analytics_grade_distribution($1)`,
      [w.schoolA],
    );
    expect(other.reduce((a, b) => a + Number(b.results), 0)).toBe(0);
    const avg = await rows<{ subject_name: string; avg_percent: string }>(
      w.teacherA1,
      `select subject_name, avg_percent from public.analytics_subject_averages($1)`,
      [w.schoolA],
    );
    expect(avg.map((a) => a.subject_name)).toEqual(['Mathematics']);
    expect(Number(avg[0]!.avg_percent)).toBe(72.5);
  });

  it('students aggregate only their own published results', async () => {
    const dist = await rows<{ results: string }>(
      w.studentA1,
      `select * from public.analytics_grade_distribution($1)`,
      [w.schoolA],
    );
    expect(dist.reduce((a, b) => a + Number(b.results), 0)).toBe(1);
  });

  it('attendance trend aggregates by week', async () => {
    await w.db.asUser(w.teacherA1, async () => {
      for (const [stu, status] of [
        [w.stuA1, 'present'],
        [w.stuA2, 'absent'],
        [w.stuA3, 'excused'],
      ] as const) {
        await w.db.pg.query(
          `insert into public.attendance_records (school_id, class_id, student_id, attendance_date, status, recorded_by) values ($1,$2,$3,current_date - 1,$4,$5)`,
          [w.schoolA, w.classA, stu, status, w.teacherA1],
        );
      }
    });
    const t = await rows<{ present: string; absent: string; excused: string }>(
      w.teacherA1,
      `select * from public.analytics_attendance_by_week($1,$2,current_date - 30,current_date)`,
      [w.schoolA, w.classA],
    );
    expect(
      t.reduce((a, b) => a + Number(b.present) + Number(b.absent) + Number(b.excused), 0),
    ).toBeGreaterThanOrEqual(3);
  });
});

describe('school creation', () => {
  it('individual workspaces make the creator both administrator and teacher', async () => {
    const id = await w.db.createUser({ email: 'solo@teacher.test', intent: 'teacher' });
    const school = await w.db.asUser(
      id,
      async () =>
        (
          await w.db.pg.query<{ id: string }>(
            `select public.create_school('Solo Tutoring','individual') as id`,
          )
        ).rows[0]!.id,
    );
    const roles = await rows<{ role: string }>(
      id,
      `select role from public.school_memberships where school_id = $1 order by role`,
      [school],
    );
    expect(roles.map((r) => r.role)).toEqual(['school_admin', 'teacher']);
    const scale = await rows<{ n: string }>(
      id,
      `select count(*) as n from public.grading_scale_levels where school_id = $1`,
      [school],
    );
    expect(Number(scale[0]!.n)).toBe(13);
  });

  it('caps schools per account and validates academic years', async () => {
    const id = await w.db.createUser({ email: 'many@x.test', intent: 'school_admin' });
    await w.db.asUser(id, async () => {
      for (let i = 0; i < 5; i++)
        await w.db.pg.query(`select public.create_school($1,'school')`, [`School ${i}`]);
    });
    expect(await failsAs(id, `select public.create_school('One too many','school')`)).toMatch(
      /limit reached/,
    );
    const id2 = await w.db.createUser({ email: 'year@x.test' });
    expect(
      await failsAs(
        id2,
        `select public.create_school('Short Year','school','UTC',null,null,'Y','2026-09-01','2026-09-10')`,
      ),
    ).toMatch(/at least 30 days/);
  });
});
