'use server';

import { revalidatePath } from 'next/cache';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/types/database';
import { createClient } from '@/lib/supabase/server';
import { fail, ok, zodFail, type ActionResult } from '@/lib/action';
import { authorize, run, userFacing } from '@/lib/server/guard';
import { computeTermGrades, type TermResult } from '@/lib/calculations/term';
import {
  categoriesSchema,
  commentSchema,
  correctionSchema,
  gradingSettingsSchema,
  nullIfEmpty,
  resultSchema,
} from '@/lib/validations/domain';
import { uuidSchema } from '@/lib/validations/common';
import { loadGradebookBase } from '@/features/gradebook/data';

type Supa = SupabaseClient<Database>;
const refresh = () => revalidatePath('/', 'layout');

/** Validates a score against the assignment limits. Mirrors the database trigger so the message is clear. */
async function checkScore(supabase: Supa, assignmentId: string, status: string, score: string) {
  const { data: a, error } = await supabase
    .from('assignments')
    .select('id, school_id, max_points, allow_extra_credit, class_subject_id')
    .eq('id', assignmentId)
    .maybeSingle();
  if (error || !a)
    return {
      error: 'This assignment could not be found or you do not have access to it.' as const,
    };
  if (status !== 'graded') return { assignment: a, value: null };
  if (score === '')
    return {
      error: 'Enter a score, or choose a status other than graded.' as const,
      field: 'score' as const,
    };
  const value = Number(score);
  const limit = a.allow_extra_credit ? Number(a.max_points) * 3 : Number(a.max_points);
  if (value > limit)
    return {
      error:
        `The score cannot be more than ${limit}${a.allow_extra_credit ? ' (extra credit included)' : ''}.` as const,
      field: 'score' as const,
    };
  return { assignment: a, value };
}

/** Creates or updates the result for one student on one assignment. Published grades are refused by the database. */
export async function saveResultAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const parsed = resultSchema.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    const ctx = await authorize('gradebook.edit');
    const v = parsed.data;
    const supabase = await createClient();
    const check = await checkScore(supabase, v.assignmentId, v.status, v.score);
    if ('error' in check)
      return fail(check.error!, check.field ? { [check.field]: check.error! } : undefined);
    const score = check.value;

    const { data: existing, error: readError } = await supabase
      .from('assessment_results')
      .select('id')
      .eq('assignment_id', v.assignmentId)
      .eq('student_id', v.studentId)
      .maybeSingle();
    if (readError) return fail(userFacing(readError));

    if (existing) {
      const { error } = await supabase
        .from('assessment_results')
        .update({ score, status: v.status, is_late: v.isLate })
        .eq('id', existing.id);
      if (error) return fail(userFacing(error, 'The grade could not be saved.'));
      return ok({ id: existing.id });
    }
    const { data, error } = await supabase
      .from('assessment_results')
      .insert({
        school_id: ctx.school.schoolId,
        assignment_id: v.assignmentId,
        student_id: v.studentId,
        score,
        status: v.status,
        is_late: v.isLate,
      })
      .select('id')
      .single();
    if (error || !data) return fail(userFacing(error, 'The grade could not be saved.'));
    return ok({ id: data.id });
  });
}

/** Changes a published grade. A written reason is mandatory and is recorded in the grade history. */
export async function correctGradeAction(input: unknown): Promise<ActionResult> {
  return run(async () => {
    const parsed = correctionSchema.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    await authorize('gradebook.edit');
    const v = parsed.data;
    const supabase = await createClient();
    const check = await checkScore(supabase, v.assignmentId, v.status, v.score);
    if ('error' in check)
      return fail(check.error!, check.field ? { [check.field]: check.error! } : undefined);
    const { data: result } = await supabase
      .from('assessment_results')
      .select('id')
      .eq('assignment_id', v.assignmentId)
      .eq('student_id', v.studentId)
      .maybeSingle();
    if (!result) return fail('There is no grade to correct yet. Enter the grade first.');
    // The function accepts null for non-graded statuses; the generated signature is narrower than the SQL.
    const { error } = await supabase.rpc('correct_grade', {
      p_result_id: result.id,
      p_score: check.value as unknown as number,
      p_status: v.status,
      p_is_late: v.isLate,
      p_reason: v.reason,
    });
    if (error) return fail(userFacing(error, 'The correction could not be saved.'));
    refresh();
    return ok();
  });
}

export interface HistoryEntry {
  id: number;
  changeType: string;
  oldScore: number | null;
  newScore: number | null;
  oldStatus: string | null;
  newStatus: string | null;
  reason: string | null;
  changedAt: string;
}

export async function getGradeHistoryAction(
  assignmentId: string,
  studentId: string,
): Promise<ActionResult<HistoryEntry[]>> {
  return run(async () => {
    const a = uuidSchema.safeParse(assignmentId);
    const s = uuidSchema.safeParse(studentId);
    if (!a.success || !s.success) return fail('Invalid grade reference.');
    await authorize('gradebook.edit');
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('grade_history')
      .select('id, change_type, old_score, new_score, old_status, new_status, reason, changed_at')
      .eq('assignment_id', a.data)
      .eq('student_id', s.data)
      .order('changed_at', { ascending: false })
      .limit(50);
    if (error) return fail(userFacing(error));
    return ok(
      (data ?? []).map((h) => ({
        id: h.id,
        changeType: h.change_type,
        oldScore: h.old_score === null ? null : Number(h.old_score),
        newScore: h.new_score === null ? null : Number(h.new_score),
        oldStatus: h.old_status,
        newStatus: h.new_status,
        reason: h.reason,
        changedAt: h.changed_at,
      })),
    );
  });
}

export async function saveGradeCommentAction(input: unknown): Promise<ActionResult> {
  return run(async () => {
    const parsed = commentSchema.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    const ctx = await authorize('gradebook.edit');
    const v = parsed.data;
    const supabase = await createClient();
    const { error } = await supabase.from('grade_comments').insert({
      school_id: ctx.school.schoolId,
      result_id: v.resultId,
      author_id: ctx.user.id,
      body: v.body,
      visible_to_student: v.visibleToStudent,
    });
    if (error) return fail(userFacing(error, 'The comment could not be saved.'));
    refresh();
    return ok();
  });
}

export async function setAssignmentStatusAction(
  assignmentId: string,
  status: 'draft' | 'published' | 'archived',
): Promise<ActionResult> {
  return run(async () => {
    const id = uuidSchema.safeParse(assignmentId);
    if (!id.success) return fail('Invalid assignment.');
    const ctx = await authorize('assignments.manage');
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('assignments')
      .update({ status, published_at: status === 'published' ? new Date().toISOString() : null })
      .eq('id', id.data)
      .eq('school_id', ctx.school.schoolId)
      .select('id');
    if (error) return fail(userFacing(error));
    if (!data?.length) return fail('That assignment could not be updated.');
    refresh();
    return ok();
  });
}

export async function publishAssignmentResultsAction(
  assignmentId: string,
): Promise<ActionResult<{ published: number }>> {
  return run(async () => {
    const id = uuidSchema.safeParse(assignmentId);
    if (!id.success) return fail('Invalid assignment.');
    await authorize('gradebook.publish');
    const supabase = await createClient();
    const { data, error } = await supabase.rpc('publish_assignment_results', {
      p_assignment_id: id.data,
    });
    if (error) return fail(userFacing(error, 'The grades could not be published.'));
    refresh();
    const count = (data as { published?: number } | null)?.published ?? 0;
    return ok({ published: Number(count) });
  });
}

export async function unpublishAssignmentResultsAction(
  assignmentId: string,
): Promise<ActionResult<{ hidden: number }>> {
  return run(async () => {
    const id = uuidSchema.safeParse(assignmentId);
    if (!id.success) return fail('Invalid assignment.');
    await authorize('gradebook.publish');
    const supabase = await createClient();
    const { data, error } = await supabase.rpc('unpublish_assignment_results', {
      p_assignment_id: id.data,
    });
    if (error) return fail(userFacing(error, 'The grades could not be unpublished.'));
    refresh();
    return ok({ hidden: Number(data ?? 0) });
  });
}

export async function replaceGradingCategoriesAction(
  classSubjectId: string,
  input: unknown,
): Promise<ActionResult> {
  return run(async () => {
    const id = uuidSchema.safeParse(classSubjectId);
    if (!id.success) return fail('Invalid class subject.');
    const parsed = categoriesSchema.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    await authorize('gradebook.edit');
    const supabase = await createClient();
    const payload = parsed.data.categories.map((c) => ({
      ...(c.id ? { id: c.id } : {}),
      name: c.name,
      weight: Number(c.weight),
      drop_lowest: Number(c.dropLowest),
    }));
    const { error } = await supabase.rpc('replace_grading_categories', {
      p_class_subject_id: id.data,
      p_categories: payload,
    });
    if (error) return fail(userFacing(error, 'The categories could not be saved.'));
    refresh();
    return ok();
  });
}

export async function updateGradingSettingsAction(
  classSubjectId: string,
  input: unknown,
): Promise<ActionResult> {
  return run(async () => {
    const id = uuidSchema.safeParse(classSubjectId);
    if (!id.success) return fail('Invalid class subject.');
    const parsed = gradingSettingsSchema.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    const ctx = await authorize('academics.manage');
    const supabase = await createClient();
    const v = parsed.data;
    const { data, error } = await supabase
      .from('class_subjects')
      .update({
        calc_method: v.calcMethod,
        rounding_mode: v.roundingMode,
        rounding_precision: Number(v.roundingPrecision),
        grading_scale_id: nullIfEmpty(v.scaleId),
      })
      .eq('id', id.data)
      .eq('school_id', ctx.school.schoolId)
      .select('id');
    if (error) return fail(userFacing(error, 'The grading settings could not be saved.'));
    if (!data?.length) return fail('These settings could not be saved.');
    refresh();
    return ok();
  });
}

/**
 * Publishes term grades. The numbers are computed here, on the server, from the database, so the published grade
 * always matches the gradebook and cannot be forged from the browser.
 */
export async function publishTermGradesAction(
  classSubjectId: string,
  termId: string,
  note: string,
): Promise<ActionResult<{ publicationId: string; students: number }>> {
  return run(async () => {
    const id = uuidSchema.safeParse(classSubjectId);
    const term = uuidSchema.safeParse(termId);
    if (!id.success || !term.success) return fail('Choose a class and a term first.');
    await authorize('gradebook.publish');
    const supabase = await createClient();
    const base = await loadGradebookBase(supabase, id.data);
    if (!base) return fail('This class subject could not be found.');

    const termAssignments = base.assignments.filter(
      (a) => a.termId === term.data && a.status === 'published',
    );
    if (termAssignments.length === 0)
      return fail('Publish at least one assignment in this term before publishing term grades.');
    const termIds = new Set(termAssignments.map((a) => a.id));
    const results: TermResult[] = base.results
      .filter((r) => termIds.has(r.assignmentId))
      .map((r) => ({
        assignmentId: r.assignmentId,
        studentId: r.studentId,
        score: r.score,
        status: r.status,
      }));

    const grades = computeTermGrades({
      calcMethod: base.classSubject.calcMethod,
      roundingMode: base.classSubject.roundingMode,
      roundingPrecision: base.classSubject.roundingPrecision,
      categories: base.categories,
      assignments: termAssignments.map((a) => ({
        id: a.id,
        categoryId: a.categoryId,
        maxPoints: a.maxPoints,
        weight: a.weight,
      })),
      results,
      students: base.students.map((s) => s.id),
      scale: base.scale,
    });
    if (grades.every((g) => g.percentage === null))
      return fail('No graded work exists in this term yet, so there is nothing to publish.');

    // CategoryResult is plain, JSON-serialisable data; the cast only bridges the interface-to-Json typing.
    const payload = grades.map((g) => ({
      student_id: g.studentId,
      percentage: g.percentage,
      letter: g.letter,
      gpa_points: g.gpaPoints,
      breakdown: g.breakdown as unknown as Json,
    }));
    const { data, error } = await supabase.rpc('publish_term_grades', {
      p_class_subject_id: id.data,
      p_term_id: term.data,
      p_grades: payload,
      p_note: nullIfEmpty(note.trim()) ?? undefined,
    });
    if (error) return fail(userFacing(error, 'The term grades could not be published.'));
    refresh();
    const body = (data ?? {}) as { publication_id?: string; students?: number };
    return ok({ publicationId: body.publication_id ?? '', students: Number(body.students ?? 0) });
  });
}
