'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { fail, ok, zodFail, type ActionResult } from '@/lib/action';
import { authorize, run, userFacing } from '@/lib/server/guard';
import { attendanceSchema, nullIfEmpty } from '@/lib/validations/domain';

/**
 * Saves one class register. Existing rows are updated in place and missing ones inserted. The column grants do not
 * allow an upsert (it would try to rewrite school_id and class_id), so the split is done here.
 */
export async function saveAttendanceAction(
  input: unknown,
): Promise<ActionResult<{ saved: number }>> {
  return run(async () => {
    const parsed = attendanceSchema.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    const ctx = await authorize('attendance.record');
    const v = parsed.data;
    const supabase = await createClient();
    const schoolId = ctx.school.schoolId;

    const { data: existing, error: readError } = await supabase
      .from('attendance_records')
      .select('id, student_id')
      .eq('class_id', v.classId)
      .eq('attendance_date', v.date);
    if (readError) return fail(userFacing(readError));
    const existingByStudent = new Map((existing ?? []).map((r) => [r.student_id, r.id]));

    const toInsert = v.records
      .filter((r) => !existingByStudent.has(r.studentId))
      .map((r) => ({
        school_id: schoolId,
        class_id: v.classId,
        student_id: r.studentId,
        attendance_date: v.date,
        status: r.status,
        note: nullIfEmpty(r.note ?? ''),
        recorded_by: ctx.user.id,
        updated_by: ctx.user.id,
      }));
    if (toInsert.length > 0) {
      const { error } = await supabase.from('attendance_records').insert(toInsert);
      if (error)
        return fail(
          userFacing(
            error,
            'The register could not be saved. Check that every student is enrolled in this class.',
          ),
        );
    }

    const updates = v.records.filter((r) => existingByStudent.has(r.studentId));
    const results = await Promise.all(
      updates.map((r) =>
        supabase
          .from('attendance_records')
          .update({ status: r.status, note: nullIfEmpty(r.note ?? ''), updated_by: ctx.user.id })
          .eq('id', existingByStudent.get(r.studentId)!),
      ),
    );
    const failed = results.find((r) => r.error);
    if (failed?.error)
      return fail(userFacing(failed.error, 'Some rows could not be saved. Refresh and try again.'));

    revalidatePath('/attendance');
    return ok({ saved: v.records.length });
  });
}
