'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { fail, ok, zodFail, type ActionResult } from '@/lib/action';
import { authorize, run, userFacing } from '@/lib/server/guard';
import { ForbiddenError, getAppContext } from '@/lib/auth/session';
import {
  academicTermSchema,
  academicYearSchema,
  createSchoolSchema,
  inviteSchema,
  nullIfEmpty,
  schoolSettingsSchema,
} from '@/lib/validations/domain';
import { emailSchema, uuidSchema } from '@/lib/validations/common';

const refresh = () => revalidatePath('/', 'layout');

async function requirePlatformAdmin() {
  const ctx = await getAppContext();
  if (!ctx) throw new ForbiddenError('Please sign in again.');
  if (!ctx.isPlatformAdmin) throw new ForbiddenError('Only platform administrators can do that.');
  return ctx;
}

// ---------------------------------------------------------------------------------------------
// School settings
// ---------------------------------------------------------------------------------------------

export async function updateSchoolSettingsAction(input: unknown): Promise<ActionResult> {
  return run(async () => {
    const parsed = schoolSettingsSchema.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    const ctx = await authorize('school.manage');
    const v = parsed.data;
    const supabase = await createClient();
    const { error } = await supabase
      .from('schools')
      .update({
        name: v.name,
        timezone: v.timezone,
        contact_email: nullIfEmpty(v.contactEmail),
        contact_phone: nullIfEmpty(v.contactPhone),
        address: nullIfEmpty(v.address),
        country: nullIfEmpty(v.country),
      })
      .eq('id', ctx.school.schoolId);
    if (error) return fail(userFacing(error));
    refresh();
    return ok();
  });
}

// ---------------------------------------------------------------------------------------------
// Academic years and terms
// ---------------------------------------------------------------------------------------------

export async function createAcademicYearAction(
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const parsed = academicYearSchema.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    const ctx = await authorize('academics.manage');
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('academic_years')
      .insert({
        school_id: ctx.school.schoolId,
        name: parsed.data.name,
        starts_on: parsed.data.startsOn,
        ends_on: parsed.data.endsOn,
      })
      .select('id')
      .single();
    if (error || !data)
      return fail(
        userFacing(error, 'That academic year could not be saved. Check the name and dates.'),
      );
    refresh();
    return ok({ id: data.id });
  });
}

/** Moves the "current" flag to one year. The partial unique index means the old flag is cleared first. */
export async function setCurrentAcademicYearAction(yearId: string): Promise<ActionResult> {
  return run(async () => {
    const id = uuidSchema.safeParse(yearId);
    if (!id.success) return fail('Invalid academic year.');
    const ctx = await authorize('academics.manage');
    const supabase = await createClient();
    const sid = ctx.school.schoolId;
    const { data: target } = await supabase
      .from('academic_years')
      .select('id')
      .eq('id', id.data)
      .eq('school_id', sid)
      .maybeSingle();
    if (!target) return fail('That academic year could not be found.');
    const clear = await supabase
      .from('academic_years')
      .update({ is_current: false })
      .eq('school_id', sid)
      .eq('is_current', true);
    if (clear.error) return fail(userFacing(clear.error));
    const set = await supabase
      .from('academic_years')
      .update({ is_current: true, status: 'active' })
      .eq('id', id.data)
      .eq('school_id', sid);
    if (set.error) return fail(userFacing(set.error));
    refresh();
    return ok();
  });
}

export async function setAcademicYearArchivedAction(
  yearId: string,
  archived: boolean,
): Promise<ActionResult> {
  return run(async () => {
    const id = uuidSchema.safeParse(yearId);
    if (!id.success) return fail('Invalid academic year.');
    const ctx = await authorize('academics.manage');
    const supabase = await createClient();
    const update = archived
      ? { status: 'archived' as const, is_current: false }
      : { status: 'active' as const };
    const { error } = await supabase
      .from('academic_years')
      .update(update)
      .eq('id', id.data)
      .eq('school_id', ctx.school.schoolId);
    if (error) return fail(userFacing(error));
    refresh();
    return ok();
  });
}

export async function createAcademicTermAction(
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const parsed = academicTermSchema.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    const ctx = await authorize('academics.manage');
    const supabase = await createClient();
    const v = parsed.data;
    const { data, error } = await supabase
      .from('academic_terms')
      .insert({
        school_id: ctx.school.schoolId,
        academic_year_id: v.yearId,
        name: v.name,
        starts_on: v.startsOn,
        ends_on: v.endsOn,
        sort_order: Number(v.sortOrder),
      })
      .select('id')
      .single();
    if (error || !data)
      return fail(
        userFacing(error, 'That term could not be saved. Check the name, dates and academic year.'),
      );
    refresh();
    return ok({ id: data.id });
  });
}

export async function setCurrentTermAction(termId: string): Promise<ActionResult> {
  return run(async () => {
    const id = uuidSchema.safeParse(termId);
    if (!id.success) return fail('Invalid term.');
    const ctx = await authorize('academics.manage');
    const supabase = await createClient();
    const sid = ctx.school.schoolId;
    const { data: target } = await supabase
      .from('academic_terms')
      .select('id')
      .eq('id', id.data)
      .eq('school_id', sid)
      .maybeSingle();
    if (!target) return fail('That term could not be found.');
    const clear = await supabase
      .from('academic_terms')
      .update({ is_current: false })
      .eq('school_id', sid)
      .eq('is_current', true);
    if (clear.error) return fail(userFacing(clear.error));
    const set = await supabase
      .from('academic_terms')
      .update({ is_current: true })
      .eq('id', id.data)
      .eq('school_id', sid);
    if (set.error) return fail(userFacing(set.error));
    refresh();
    return ok();
  });
}

export async function deleteAcademicTermAction(termId: string): Promise<ActionResult> {
  return run(async () => {
    const id = uuidSchema.safeParse(termId);
    if (!id.success) return fail('Invalid term.');
    const ctx = await authorize('academics.manage');
    const supabase = await createClient();
    const { error } = await supabase
      .from('academic_terms')
      .delete()
      .eq('id', id.data)
      .eq('school_id', ctx.school.schoolId);
    if (error) return fail(userFacing(error, 'This term cannot be removed.'));
    refresh();
    return ok();
  });
}

// ---------------------------------------------------------------------------------------------
// Invitations and memberships
// ---------------------------------------------------------------------------------------------

/**
 * Creates a single-use invitation. Teacher and administrator invitations are issued by school administrators;
 * student invitations can also be issued by teachers. The token is returned once so it can be shared out-of-band.
 */
export async function createInvitationAction(
  input: unknown,
): Promise<ActionResult<{ token: string }>> {
  return run(async () => {
    const parsed = inviteSchema.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    const v = parsed.data;
    const ctx = await authorize(v.role === 'student' ? 'students.manage' : 'members.manage');
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('school_invitations')
      .insert({
        school_id: ctx.school.schoolId,
        role: v.role,
        email: nullIfEmpty(v.email),
        student_id: nullIfEmpty(v.studentId),
        invited_by: ctx.user.id,
      })
      .select('token')
      .single();
    if (error || !data) return fail(userFacing(error, 'The invitation could not be created.'));
    refresh();
    return ok({ token: data.token });
  });
}

export async function revokeInvitationAction(invitationId: string): Promise<ActionResult> {
  return run(async () => {
    const id = uuidSchema.safeParse(invitationId);
    if (!id.success) return fail('Invalid invitation.');
    const ctx = await authorize('students.manage');
    const supabase = await createClient();
    const { error } = await supabase
      .from('school_invitations')
      .update({ status: 'revoked' })
      .eq('id', id.data)
      .eq('school_id', ctx.school.schoolId)
      .eq('status', 'pending');
    if (error) return fail(userFacing(error));
    refresh();
    return ok();
  });
}

export async function setMembershipStatusAction(
  membershipId: string,
  status: 'active' | 'suspended',
): Promise<ActionResult> {
  return run(async () => {
    const id = uuidSchema.safeParse(membershipId);
    if (!id.success) return fail('Invalid membership.');
    const ctx = await authorize('members.manage');
    const supabase = await createClient();
    const { data: membership } = await supabase
      .from('school_memberships')
      .select('user_id')
      .eq('id', id.data)
      .maybeSingle();
    if (!membership) return fail('That membership could not be found.');
    if (membership.user_id === ctx.user.id) return fail('You cannot suspend your own membership.');
    const { error } = await supabase
      .from('school_memberships')
      .update({ status })
      .eq('id', id.data);
    if (error) return fail(userFacing(error));
    refresh();
    return ok();
  });
}

export async function removeMembershipAction(membershipId: string): Promise<ActionResult> {
  return run(async () => {
    const id = uuidSchema.safeParse(membershipId);
    if (!id.success) return fail('Invalid membership.');
    const ctx = await authorize('members.manage');
    const supabase = await createClient();
    const { data: membership } = await supabase
      .from('school_memberships')
      .select('user_id')
      .eq('id', id.data)
      .maybeSingle();
    if (!membership) return fail('That membership could not be found.');
    if (membership.user_id === ctx.user.id) return fail('You cannot remove your own membership.');
    const { error } = await supabase.from('school_memberships').delete().eq('id', id.data);
    if (error)
      return fail(
        userFacing(
          error,
          'This membership cannot be removed. A school must keep at least one administrator.',
        ),
      );
    refresh();
    return ok();
  });
}

// ---------------------------------------------------------------------------------------------
// Platform administration
// ---------------------------------------------------------------------------------------------

/**
 * Creates a school for another administrator. create_school makes the caller an administrator, so once the
 * requested administrator is attached the platform administrator removes their own membership. Platform staff
 * therefore do not keep academic access to schools they only set up.
 */
export async function platformCreateSchoolAction(
  input: unknown,
): Promise<ActionResult<{ schoolId: string }>> {
  return run(async () => {
    const parsed = createSchoolSchema.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    const ctx = await requirePlatformAdmin();
    const supabase = await createClient();
    const v = parsed.data;
    const { data: schoolId, error } = await supabase.rpc('create_school', {
      p_name: v.name,
      p_kind: 'school',
      p_timezone: v.timezone,
      p_contact_email: nullIfEmpty(v.contactEmail) ?? undefined,
    });
    if (error || !schoolId) return fail(userFacing(error, 'The school could not be created.'));

    const added = await supabase.rpc('platform_add_school_admin', {
      p_school_id: schoolId,
      p_email: v.adminEmail,
    });
    if (added.error) {
      refresh();
      return fail(
        `The school was created, but its administrator was not added: ${userFacing(added.error, 'unknown error')} Add an administrator from the school page once they have verified their email.`,
      );
    }
    await supabase
      .from('school_memberships')
      .delete()
      .eq('school_id', schoolId)
      .eq('user_id', ctx.user.id);
    refresh();
    return ok({ schoolId });
  });
}

export async function platformAddSchoolAdminAction(
  schoolId: string,
  email: string,
): Promise<ActionResult> {
  return run(async () => {
    const sid = uuidSchema.safeParse(schoolId);
    const mail = emailSchema.safeParse(email);
    if (!sid.success || !mail.success) return fail('Enter a valid school and email address.');
    await requirePlatformAdmin();
    const supabase = await createClient();
    const { error } = await supabase.rpc('platform_add_school_admin', {
      p_school_id: sid.data,
      p_email: mail.data,
    });
    if (error) return fail(userFacing(error, 'That administrator could not be added.'));
    refresh();
    return ok();
  });
}

export async function platformSetSchoolStatusAction(
  schoolId: string,
  status: 'active' | 'archived',
): Promise<ActionResult> {
  return run(async () => {
    const sid = uuidSchema.safeParse(schoolId);
    if (!sid.success) return fail('Invalid school.');
    await requirePlatformAdmin();
    const supabase = await createClient();
    const { error } = await supabase.from('schools').update({ status }).eq('id', sid.data);
    if (error) return fail(userFacing(error));
    refresh();
    return ok();
  });
}
