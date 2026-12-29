'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';
import { createClient } from '@/lib/supabase/server';
import { fail, ok, zodFail, type ActionResult } from '@/lib/action';
import { authorize, run, userFacing } from '@/lib/server/guard';
import { todayInZone } from '@/lib/calculations/dates';
import {
  classSchema,
  assignSubjectSchema,
  nullIfEmpty,
  parseCategoryTemplate,
  subjectSchema,
} from '@/lib/validations/domain';
import { uuidSchema } from '@/lib/validations/common';

const refresh = () => revalidatePath('/', 'layout');
type Supa = SupabaseClient<Database>;

/** Teachers and classes must belong to the same school; foreign keys alone do not prove membership. */
async function isActiveStaff(supabase: Supa, schoolId: string, userId: string): Promise<boolean> {
  const { data } = await supabase
    .from('school_memberships')
    .select('id')
    .eq('school_id', schoolId)
    .eq('user_id', userId)
    .eq('status', 'active')
    .in('role', ['teacher', 'school_admin'])
    .limit(1);
  return !!data?.length;
}

// ---------------------------------------------------------------------------------------------
// Classes
// ---------------------------------------------------------------------------------------------

const classFields = (v: z.infer<typeof classSchema>) => ({
  name: v.name,
  academic_year_id: v.academicYearId,
  grade_level: nullIfEmpty(v.gradeLevel),
  section: nullIfEmpty(v.section),
  room: nullIfEmpty(v.room),
  capacity: v.capacity === '' ? null : Number(v.capacity),
  homeroom_teacher_id: nullIfEmpty(v.homeroomTeacherId),
});

const CLASS_DUPLICATE = 'A class with this name already exists in that academic year.';

export async function createClassAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const parsed = classSchema.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    const ctx = await authorize('academics.manage');
    const supabase = await createClient();
    const fields = classFields(parsed.data);
    if (
      fields.homeroom_teacher_id &&
      !(await isActiveStaff(supabase, ctx.school.schoolId, fields.homeroom_teacher_id))
    ) {
      return fail(
        'The homeroom teacher must be an active teacher or administrator in this school.',
        { homeroomTeacherId: 'Choose a teacher from this school' },
      );
    }
    const { data, error } = await supabase
      .from('classes')
      .insert({ ...fields, school_id: ctx.school.schoolId })
      .select('id')
      .single();
    if (error?.code === '23505') return fail(CLASS_DUPLICATE);
    if (error || !data) return fail(userFacing(error, 'The class could not be saved.'));
    refresh();
    return ok({ id: data.id });
  });
}

export async function updateClassAction(classId: string, input: unknown): Promise<ActionResult> {
  return run(async () => {
    const id = uuidSchema.safeParse(classId);
    if (!id.success) return fail('Invalid class.');
    const parsed = classSchema.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    const ctx = await authorize('academics.manage');
    const supabase = await createClient();
    const fields = classFields(parsed.data);
    if (
      fields.homeroom_teacher_id &&
      !(await isActiveStaff(supabase, ctx.school.schoolId, fields.homeroom_teacher_id))
    ) {
      return fail(
        'The homeroom teacher must be an active teacher or administrator in this school.',
        { homeroomTeacherId: 'Choose a teacher from this school' },
      );
    }
    const { data, error } = await supabase
      .from('classes')
      .update(fields)
      .eq('id', id.data)
      .eq('school_id', ctx.school.schoolId)
      .select('id');
    if (error?.code === '23505') return fail(CLASS_DUPLICATE);
    if (error) return fail(userFacing(error));
    if (!data?.length) return fail('That class could not be updated.');
    refresh();
    return ok();
  });
}

export async function setClassStatusAction(
  classId: string,
  status: 'active' | 'archived',
): Promise<ActionResult> {
  return run(async () => {
    const id = uuidSchema.safeParse(classId);
    if (!id.success) return fail('Invalid class.');
    const ctx = await authorize('academics.manage');
    const supabase = await createClient();
    const { error } = await supabase
      .from('classes')
      .update({ status })
      .eq('id', id.data)
      .eq('school_id', ctx.school.schoolId);
    if (error) return fail(userFacing(error));
    refresh();
    return ok();
  });
}

// ---------------------------------------------------------------------------------------------
// Enrolment
// ---------------------------------------------------------------------------------------------

const idList = z
  .array(uuidSchema)
  .min(1, 'Choose at least one student')
  .max(300, 'Enrol at most 300 students at a time');

/** Enrols students into a class. Previously withdrawn students are reactivated rather than duplicated. */
export async function enrollStudentsAction(
  classId: string,
  studentIds: unknown,
): Promise<ActionResult<{ enrolled: number; reactivated: number }>> {
  return run(async () => {
    const cid = uuidSchema.safeParse(classId);
    const sids = idList.safeParse(studentIds);
    if (!cid.success) return fail('Invalid class.');
    if (!sids.success) return fail(sids.error.issues[0]?.message ?? 'Choose students to enrol.');
    const ctx = await authorize('enrollment.manage');
    const supabase = await createClient();
    const today = todayInZone(ctx.school.timezone);

    const { data: existing, error: readError } = await supabase
      .from('class_enrollments')
      .select('id, student_id, status')
      .eq('class_id', cid.data)
      .in('student_id', sids.data);
    if (readError) return fail(userFacing(readError));
    const byStudent = new Map((existing ?? []).map((e) => [e.student_id, e]));

    const toInsert = sids.data
      .filter((s) => !byStudent.has(s))
      .map((student_id) => ({
        school_id: ctx.school.schoolId,
        class_id: cid.data,
        student_id,
        enrolled_on: today,
        created_by: ctx.user.id,
      }));
    const toReactivate = (existing ?? []).filter((e) => e.status !== 'active');

    if (toInsert.length) {
      const { error } = await supabase.from('class_enrollments').insert(toInsert);
      if (error)
        return fail(
          userFacing(
            error,
            'Some students could not be enrolled. Check that they belong to this school.',
          ),
        );
    }
    for (const e of toReactivate) {
      const { error } = await supabase
        .from('class_enrollments')
        .update({ status: 'active', left_on: null })
        .eq('id', e.id);
      if (error) return fail(userFacing(error));
    }
    refresh();
    return ok({ enrolled: toInsert.length, reactivated: toReactivate.length });
  });
}

export async function setEnrollmentStatusAction(
  enrollmentId: string,
  status: 'active' | 'withdrawn' | 'transferred',
): Promise<ActionResult> {
  return run(async () => {
    const id = uuidSchema.safeParse(enrollmentId);
    if (!id.success) return fail('Invalid enrolment.');
    const ctx = await authorize('enrollment.manage');
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('class_enrollments')
      .update({ status, left_on: status === 'active' ? null : todayInZone(ctx.school.timezone) })
      .eq('id', id.data)
      .select('id');
    if (error) return fail(userFacing(error));
    if (!data?.length) return fail('That enrolment could not be updated.');
    refresh();
    return ok();
  });
}

export async function removeEnrollmentAction(enrollmentId: string): Promise<ActionResult> {
  return run(async () => {
    const id = uuidSchema.safeParse(enrollmentId);
    if (!id.success) return fail('Invalid enrolment.');
    await authorize('enrollment.manage');
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('class_enrollments')
      .delete()
      .eq('id', id.data)
      .select('id');
    if (error) return fail(userFacing(error));
    if (!data?.length) return fail('That enrolment could not be removed.');
    refresh();
    return ok();
  });
}

// ---------------------------------------------------------------------------------------------
// Subjects
// ---------------------------------------------------------------------------------------------

const SUBJECT_DUPLICATE = 'Another subject already uses that name or code.';

function subjectFields(v: z.infer<typeof subjectSchema>) {
  const template = v.categoryTemplate.trim() ? parseCategoryTemplate(v.categoryTemplate) : null;
  return {
    template,
    error:
      v.categoryTemplate.trim() && !template
        ? 'Use one "Name: weight" per line, with weights totalling 100.'
        : null,
  };
}

export async function createSubjectAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const parsed = subjectSchema.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    const { template, error: templateError } = subjectFields(parsed.data);
    if (templateError) return fail(templateError, { categoryTemplate: templateError });
    const ctx = await authorize('academics.manage');
    const v = parsed.data;
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('subjects')
      .insert({
        school_id: ctx.school.schoolId,
        name: v.name,
        code: nullIfEmpty(v.code),
        description: nullIfEmpty(v.description),
        color: v.color,
        ...(template ? { category_template: template } : {}),
      })
      .select('id')
      .single();
    if (error?.code === '23505') return fail(SUBJECT_DUPLICATE);
    if (error || !data) return fail(userFacing(error, 'The subject could not be saved.'));
    refresh();
    return ok({ id: data.id });
  });
}

export async function updateSubjectAction(
  subjectId: string,
  input: unknown,
): Promise<ActionResult> {
  return run(async () => {
    const id = uuidSchema.safeParse(subjectId);
    if (!id.success) return fail('Invalid subject.');
    const parsed = subjectSchema.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    const { template, error: templateError } = subjectFields(parsed.data);
    if (templateError) return fail(templateError, { categoryTemplate: templateError });
    const ctx = await authorize('academics.manage');
    const v = parsed.data;
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('subjects')
      .update({
        name: v.name,
        code: nullIfEmpty(v.code),
        description: nullIfEmpty(v.description),
        color: v.color,
        ...(template ? { category_template: template } : {}),
      })
      .eq('id', id.data)
      .eq('school_id', ctx.school.schoolId)
      .select('id');
    if (error?.code === '23505') return fail(SUBJECT_DUPLICATE);
    if (error) return fail(userFacing(error));
    if (!data?.length) return fail('That subject could not be updated.');
    refresh();
    return ok();
  });
}

export async function setSubjectStatusAction(
  subjectId: string,
  status: 'active' | 'archived',
): Promise<ActionResult> {
  return run(async () => {
    const id = uuidSchema.safeParse(subjectId);
    if (!id.success) return fail('Invalid subject.');
    const ctx = await authorize('academics.manage');
    const supabase = await createClient();
    const { error } = await supabase
      .from('subjects')
      .update({ status })
      .eq('id', id.data)
      .eq('school_id', ctx.school.schoolId);
    if (error) return fail(userFacing(error));
    refresh();
    return ok();
  });
}

// ---------------------------------------------------------------------------------------------
// Class subjects and teachers
// ---------------------------------------------------------------------------------------------

/** Assigns a subject to a class via the database function, which copies the subject's category template. */
export async function assignSubjectAction(
  input: unknown,
): Promise<ActionResult<{ classSubjectId: string }>> {
  return run(async () => {
    const parsed = assignSubjectSchema.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    const ctx = await authorize('academics.manage');
    const supabase = await createClient();
    const v = parsed.data;
    const teacherId = nullIfEmpty(v.teacherId) ?? undefined;
    if (teacherId && !(await isActiveStaff(supabase, ctx.school.schoolId, teacherId))) {
      return fail('The teacher must be an active teacher or administrator in this school.', {
        teacherId: 'Choose a teacher from this school',
      });
    }
    const { data, error } = await supabase.rpc('assign_subject_to_class', {
      p_class_id: v.classId,
      p_subject_id: v.subjectId,
      p_teacher_id: teacherId,
    });
    if (error?.code === '23505') return fail('This subject is already assigned to that class.');
    if (error || !data) return fail(userFacing(error, 'The subject could not be assigned.'));
    refresh();
    return ok({ classSubjectId: data });
  });
}

export async function removeClassSubjectAction(classSubjectId: string): Promise<ActionResult> {
  return run(async () => {
    const id = uuidSchema.safeParse(classSubjectId);
    if (!id.success) return fail('Invalid class subject.');
    const ctx = await authorize('academics.manage');
    const supabase = await createClient();
    const [{ count: assignments }, { count: publications }] = await Promise.all([
      supabase
        .from('assignments')
        .select('id', { count: 'exact', head: true })
        .eq('class_subject_id', id.data),
      supabase
        .from('grade_publications')
        .select('id', { count: 'exact', head: true })
        .eq('class_subject_id', id.data),
    ]);
    if ((assignments ?? 0) > 0)
      return fail(
        'Remove or archive its assignments first. Subjects with assignments keep their gradebook history.',
      );
    if ((publications ?? 0) > 0)
      return fail(
        'This subject has published grades, so it cannot be removed. Archive the class instead.',
      );
    const { data, error } = await supabase
      .from('class_subjects')
      .delete()
      .eq('id', id.data)
      .eq('school_id', ctx.school.schoolId)
      .select('id');
    if (error) return fail(userFacing(error));
    if (!data?.length) return fail('That subject could not be removed.');
    refresh();
    return ok();
  });
}

/** Replaces the primary teacher for a class subject. An empty teacher id clears the assignment. */
export async function setClassSubjectTeacherAction(
  classSubjectId: string,
  teacherId: string,
): Promise<ActionResult> {
  return run(async () => {
    const id = uuidSchema.safeParse(classSubjectId);
    if (!id.success) return fail('Invalid class subject.');
    const ctx = await authorize('academics.manage');
    const supabase = await createClient();
    const tid = nullIfEmpty(teacherId);
    if (tid && !uuidSchema.safeParse(tid).success) return fail('Invalid teacher.');
    if (tid && !(await isActiveStaff(supabase, ctx.school.schoolId, tid)))
      return fail('The teacher must be an active teacher or administrator in this school.');
    const { data: cs } = await supabase
      .from('class_subjects')
      .select('id')
      .eq('id', id.data)
      .eq('school_id', ctx.school.schoolId)
      .maybeSingle();
    if (!cs) return fail('That class subject could not be found.');
    const { error: clearError } = await supabase
      .from('teacher_assignments')
      .delete()
      .eq('class_subject_id', id.data)
      .eq('school_id', ctx.school.schoolId);
    if (clearError) return fail(userFacing(clearError));
    if (tid) {
      const { error } = await supabase.from('teacher_assignments').insert({
        school_id: ctx.school.schoolId,
        class_subject_id: id.data,
        teacher_id: tid,
        is_primary: true,
        created_by: ctx.user.id,
      });
      if (error) return fail(userFacing(error, 'The teacher could not be assigned.'));
    }
    refresh();
    return ok();
  });
}
