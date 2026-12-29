'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';
import { createClient } from '@/lib/supabase/server';
import { fail, ok, zodFail, type ActionResult } from '@/lib/action';
import { authorize, run, userFacing } from '@/lib/server/guard';
import { zonedToUtcIso } from '@/lib/calculations/dates';
import { assignmentSchema, nullIfEmpty } from '@/lib/validations/domain';
import { uuidSchema } from '@/lib/validations/common';
import {
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_MIME_TYPES,
  PROGRESS_VALUES,
} from '@/features/assignments/constants';

type Supa = SupabaseClient<Database>;
const refresh = () => revalidatePath('/', 'layout');

async function schoolTimeZone(supabase: Supa, schoolId: string): Promise<string> {
  const { data } = await supabase
    .from('schools')
    .select('timezone')
    .eq('id', schoolId)
    .maybeSingle();
  return data?.timezone ?? 'UTC';
}

/** Due dates are entered in the school's timezone and stored as UTC. Missing time means the end of the day. */
function dueAtFrom(date: string, time: string, timeZone: string): string | null {
  if (!date) return null;
  return zonedToUtcIso(date, time || '23:59', timeZone);
}

/** Editable fields. The class subject is fixed when the assignment is created. */
function assignmentRow(v: z.infer<typeof assignmentSchema>, dueAt: string | null) {
  return {
    kind: v.kind,
    title: v.title,
    description: nullIfEmpty(v.description ?? ''),
    due_at: dueAt,
    max_points: Number(v.maxPoints),
    weight: Number(v.weight),
    category_id: nullIfEmpty(v.categoryId),
    term_id: nullIfEmpty(v.termId),
    allow_extra_credit: v.allowExtraCredit,
    allow_submissions: v.allowSubmissions,
    status: v.status,
  };
}

export async function createAssignmentAction(
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const parsed = assignmentSchema.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    const ctx = await authorize('assignments.manage');
    const v = parsed.data;
    const supabase = await createClient();
    const tz = await schoolTimeZone(supabase, ctx.school.schoolId);
    const row = assignmentRow(v, dueAtFrom(v.dueDate, v.dueTime, tz));
    const { data, error } = await supabase
      .from('assignments')
      .insert({
        ...row,
        school_id: ctx.school.schoolId,
        class_subject_id: v.classSubjectId,
        created_by: ctx.user.id,
        published_at: v.status === 'published' ? new Date().toISOString() : null,
      })
      .select('id')
      .single();
    if (error || !data) return fail(userFacing(error, 'The assignment could not be created.'));
    refresh();
    return ok({ id: data.id });
  });
}

export async function updateAssignmentAction(
  assignmentId: string,
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const id = uuidSchema.safeParse(assignmentId);
    if (!id.success) return fail('Invalid assignment.');
    const parsed = assignmentSchema.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    const ctx = await authorize('assignments.manage');
    const v = parsed.data;
    const supabase = await createClient();
    const tz = await schoolTimeZone(supabase, ctx.school.schoolId);
    const { data: current } = await supabase
      .from('assignments')
      .select('status, published_at')
      .eq('id', id.data)
      .maybeSingle();
    if (!current) return fail('That assignment could not be found.');
    // Keep the original publication time when the status stays "published"; set it when first published.
    const publishedAt =
      v.status === 'published'
        ? current.status === 'published'
          ? current.published_at
          : new Date().toISOString()
        : null;
    const { data, error } = await supabase
      .from('assignments')
      .update({
        ...assignmentRow(v, dueAtFrom(v.dueDate, v.dueTime, tz)),
        published_at: publishedAt,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id.data)
      .eq('school_id', ctx.school.schoolId)
      .select('id');
    if (error) return fail(userFacing(error, 'The assignment could not be saved.'));
    if (!data?.length) return fail('That assignment could not be updated.');
    refresh();
    return ok({ id: id.data });
  });
}

export async function recordAttachmentAction(
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const parsed = z
      .object({
        assignmentId: uuidSchema,
        path: z.string().min(3).max(400),
        fileName: z.string().min(1).max(200),
        mimeType: z.string(),
        size: z.number().int().positive(),
      })
      .safeParse(input);
    if (!parsed.success) return fail('The attachment details are not valid.');
    const ctx = await authorize('assignments.manage');
    const v = parsed.data;
    const schoolId = ctx.school.schoolId;
    // The file must already be in this assignment's folder, otherwise a row could point at someone else's object.
    const segments = v.path.split('/');
    if (
      segments.length !== 3 ||
      segments[0] !== schoolId ||
      segments[1] !== v.assignmentId ||
      !segments[2] ||
      v.path.includes('..') ||
      v.path.includes('\\')
    )
      return fail('The file is not in the right folder for this assignment.');
    if (!(ATTACHMENT_MIME_TYPES as readonly string[]).includes(v.mimeType))
      return fail(
        'This file type is not allowed. Use PDF, Word, Excel, PowerPoint, text, CSV or an image.',
      );
    if (v.size > ATTACHMENT_MAX_BYTES) return fail('Files can be up to 10 MB.');

    const supabase = await createClient();
    const { data, error } = await supabase
      .from('assignment_attachments')
      .insert({
        school_id: schoolId,
        assignment_id: v.assignmentId,
        storage_path: v.path,
        file_name: v.fileName,
        mime_type: v.mimeType,
        size_bytes: v.size,
        uploaded_by: ctx.user.id,
      })
      .select('id')
      .single();
    if (error || !data) {
      // Roll back the uploaded object so storage never holds a file the app does not know about.
      await supabase.storage.from('assignment-attachments').remove([v.path]);
      return fail(userFacing(error, 'The attachment could not be saved.'));
    }
    refresh();
    return ok({ id: data.id });
  });
}

export async function deleteAttachmentAction(attachmentId: string): Promise<ActionResult> {
  return run(async () => {
    const id = uuidSchema.safeParse(attachmentId);
    if (!id.success) return fail('Invalid attachment.');
    const ctx = await authorize('assignments.manage');
    const supabase = await createClient();
    const { data: row } = await supabase
      .from('assignment_attachments')
      .select('id, storage_path')
      .eq('id', id.data)
      .eq('school_id', ctx.school.schoolId)
      .maybeSingle();
    if (!row) return fail('That attachment could not be found.');
    const { error } = await supabase.from('assignment_attachments').delete().eq('id', row.id);
    if (error) return fail(userFacing(error, 'The attachment could not be removed.'));
    await supabase.storage.from('assignment-attachments').remove([row.storage_path]);
    refresh();
    return ok();
  });
}

/** Students record their own progress on published work. The database checks enrolment and submission rules. */
export async function setProgressAction(
  assignmentId: string,
  progress: string,
): Promise<ActionResult> {
  return run(async () => {
    const id = uuidSchema.safeParse(assignmentId);
    if (!id.success) return fail('Invalid assignment.');
    if (!(PROGRESS_VALUES as readonly string[]).includes(progress))
      return fail('Choose a valid progress value.');
    const supabase = await createClient();
    const { error } = await supabase.rpc('student_set_progress', {
      p_assignment_id: id.data,
      p_progress: progress,
    });
    if (error) return fail(userFacing(error, 'Your progress could not be saved.'));
    refresh();
    return ok();
  });
}
