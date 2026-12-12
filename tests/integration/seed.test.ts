import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createTestDb } from './helpers/db';

const seedSql = fs.readFileSync(path.resolve(__dirname, '../../supabase/seed.sql'), 'utf8');

describe('supabase/seed.sql (development data)', () => {
  it('runs cleanly on the migrated schema and produces a coherent demo school', async () => {
    const db = await createTestDb();
    await db.pg.exec(seedSql);
    const n = async (sql: string) => Number((await db.pg.query<{ n: number }>(sql)).rows[0]!.n);
    expect(await n(`select count(*)::int as n from auth.users`)).toBe(5);
    expect(
      await n(
        `select count(*)::int as n from public.profiles where onboarding_completed_at is not null`,
      ),
    ).toBe(5);
    expect(await n(`select count(*)::int as n from public.schools`)).toBe(1);
    expect(await n(`select count(*)::int as n from public.class_enrollments`)).toBe(3);
    expect(await n(`select count(*)::int as n from public.grading_categories`)).toBe(8);
    expect(
      await n(`select count(*)::int as n from public.assessment_results where is_published`),
    ).toBe(3);
    expect(await n(`select count(*)::int as n from public.attendance_records`)).toBeGreaterThan(10);
    // The seeded student can read exactly their own published grade, nothing else.
    const sam = '00000000-0000-4000-8000-000000000003';
    const rows = await db.asUser(
      sam,
      async () => (await db.pg.query(`select score from public.assessment_results`)).rows,
    );
    expect(rows).toHaveLength(1);
  });

  it('refuses to run when real (non-test) users exist', async () => {
    const db = await createTestDb();
    await db.createUser({ email: 'real.person@example.com' });
    await expect(db.pg.exec(seedSql)).rejects.toThrow(/Refusing to seed/);
  });
});
