'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { TablesInsert } from '@/types/database';
import { createClient } from '@/lib/supabase/server';
import { fail, ok, zodFail, type ActionResult } from '@/lib/action';
import { authorize, run, userFacing } from '@/lib/server/guard';
import { studentSchema, nullIfEmpty, STUDENT_STATUS_VALUES } from '@/lib/validations/domain';
import { isoDateSchema, uuidSchema } from '@/lib/validations/common';

const refresh = () => revalidatePath('/', 'layout');

const DUPLICATE_NUMBER = 'Another student in this school already has that student number.';

export async function createStudentAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const parsed = studentSchema.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    const ctx = await authorize('students.manage');
    const v = parsed.data;
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('students')
      .insert({
        school_id: ctx.school.schoolId,
        full_name: v.fullName,
        student_number: nullIfEmpty(v.studentNumber),
        email: nullIfEmpty(v.email),
        grade_level: nullIfEmpty(v.gradeLevel),
        enrollment_date: v.enrollmentDate,
        status: v.status,
        created_by: ctx.user.id,
      })
      .select('id')
      .single();
    if (error?.code === '23505') return fail(DUPLICATE_NUMBER);
    if (error || !data) return fail(userFacing(error, 'The student could not be saved.'));
    refresh();
    return ok({ id: data.id });
  });
}

export async function updateStudentAction(
  studentId: string,
  input: unknown,
): Promise<ActionResult> {
  return run(async () => {
    const id = uuidSchema.safeParse(studentId);
    if (!id.success) return fail('Invalid student.');
    const parsed = studentSchema.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    const ctx = await authorize('students.manage');
    const v = parsed.data;
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('students')
      .update({
        full_name: v.fullName,
        student_number: nullIfEmpty(v.studentNumber),
        email: nullIfEmpty(v.email),
        grade_level: nullIfEmpty(v.gradeLevel),
        enrollment_date: v.enrollmentDate,
        status: v.status,
      })
      .eq('id', id.data)
      .eq('school_id', ctx.school.schoolId)
      .select('id');
    if (error?.code === '23505') return fail(DUPLICATE_NUMBER);
    if (error) return fail(userFacing(error));
    if (!data?.length)
      return fail('That student could not be updated. They may have been removed.');
    refresh();
    return ok();
  });
}

/**
 * Deleting a student also deletes their results, comments and attendance. Only school administrators can do that
 * (RLS). The status "withdrawn" is the normal way to keep history while removing someone from active lists.
 */
export async function deleteStudentAction(studentId: string): Promise<ActionResult> {
  return run(async () => {
    const id = uuidSchema.safeParse(studentId);
    if (!id.success) return fail('Invalid student.');
    const ctx = await authorize('students.manage');
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('students')
      .delete()
      .eq('id', id.data)
      .eq('school_id', ctx.school.schoolId)
      .select('id');
    if (error) return fail(userFacing(error, 'This student cannot be deleted.'));
    if (!data?.length)
      return fail(
        'Only a school administrator can permanently delete a student. You can set the status to withdrawn instead.',
      );
    refresh();
    return ok();
  });
}

const importRowSchema = z.object({
  fullName: z.string().trim().min(1, 'Name is required').max(120),
  studentNumber: z.string().trim().max(40),
  email: z.union([z.literal(''), z.email({ error: 'Invalid email' }).max(254)]),
  gradeLevel: z.string().trim().max(40),
  enrollmentDate: z.union([z.literal(''), isoDateSchema]),
  status: z.enum(STUDENT_STATUS_VALUES).or(z.literal('')),
});

export interface ImportRowIssue {
  row: number;
  message: string;
}
export type ImportResult = ActionResult<{ inserted: number }> & { issues?: ImportRowIssue[] };

/** Bulk import from a parsed CSV (client parses, server validates every row before inserting anything). */
export async function importStudentsAction(rows: unknown): Promise<ImportResult> {
  return run<ImportResult>(async () => {
    const ctx = await authorize('students.manage');
    if (!Array.isArray(rows) || rows.length === 0) return fail('The file has no student rows.');
    if (rows.length > 500) return fail('Import at most 500 students at a time.');

    const issues: ImportRowIssue[] = [];
    const prepared: TablesInsert<'students'>[] = [];
    const seenNumbers = new Set<string>();
    rows.forEach((raw, index) => {
      const parsed = importRowSchema.safeParse(raw);
      if (!parsed.success) {
        issues.push({ row: index + 1, message: parsed.error.issues[0]?.message ?? 'Invalid row' });
        return;
      }
      const v = parsed.data;
      const number = v.studentNumber.toLowerCase();
      if (number && seenNumbers.has(number)) {
        issues.push({ row: index + 1, message: 'Duplicate student number within the file' });
        return;
      }
      if (number) seenNumbers.add(number);
      prepared.push({
        school_id: ctx.school.schoolId,
        full_name: v.fullName,
        student_number: nullIfEmpty(v.studentNumber),
        email: nullIfEmpty(v.email),
        grade_level: nullIfEmpty(v.gradeLevel),
        enrollment_date: v.enrollmentDate || new Date().toISOString().slice(0, 10),
        status: v.status || 'active',
        created_by: ctx.user.id,
      });
    });
    if (issues.length) {
      return Object.assign(
        fail(
          `${issues.length} row${issues.length === 1 ? '' : 's'} need attention. Nothing was imported.`,
        ),
        { issues },
      );
    }

    const supabase = await createClient();
    const { error, data } = await supabase.from('students').insert(prepared).select('id');
    if (error?.code === '23505') return fail(DUPLICATE_NUMBER + ' Nothing was imported.');
    if (error) return fail(userFacing(error, 'The import failed. Nothing was imported.'));
    refresh();
    return ok({ inserted: data?.length ?? 0 });
  });
}
