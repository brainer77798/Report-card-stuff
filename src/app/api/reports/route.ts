import { NextResponse } from 'next/server';
import { getAppContext } from '@/lib/auth/session';
import { rateLimit } from '@/lib/auth/rate-limit';
import { createClient } from '@/lib/supabase/server';
import { reportRequestSchema } from '@/lib/validations/domain';
import { buildReport } from '@/lib/exports/build';
import { renderExport } from '@/lib/exports/render';

export const dynamic = 'force-dynamic';

const jsonError = (status: number, error: string) =>
  NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });

/**
 * Generates a report in CSV, XLSX or PDF and returns it as a download. Each export is recorded in report_exports.
 * Data is read through the caller's session, so RLS limits what any report can contain.
 */
export async function POST(request: Request) {
  const ctx = await getAppContext();
  if (!ctx || !ctx.school || !ctx.user.email_confirmed_at)
    return jsonError(401, 'Sign in to export reports.');

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, 'The request could not be read.');
  }
  const parsed = reportRequestSchema.safeParse(body);
  if (!parsed.success) return jsonError(400, 'Check the report options and try again.');
  const v = parsed.data;

  if (!(await rateLimit('report_export', ctx.user.id, 30, 3600)))
    return jsonError(429, 'Too many exports. Try again in an hour.');

  const supabase = await createClient();
  const { data: school } = await supabase
    .from('schools')
    .select('timezone')
    .eq('id', ctx.school.schoolId)
    .maybeSingle();
  const built = await buildReport(
    supabase,
    ctx,
    {
      kind: v.kind,
      classSubjectId: v.classSubjectId || undefined,
      classId: v.classId || undefined,
      termId: v.termId || undefined,
      studentId: v.studentId || undefined,
    },
    school?.timezone ?? 'UTC',
  );
  if (!built.ok) return jsonError(built.status, built.error);

  const rendered = await renderExport(v.format, built.table);
  // Record the export for the school's history. Failure here does not block the download, but it is reported.
  const { error: logError } = await supabase.from('report_exports').insert({
    school_id: ctx.school.schoolId,
    requested_by: ctx.user.id,
    report_kind: v.kind,
    format: v.format,
    params: {
      classSubjectId: v.classSubjectId || null,
      classId: v.classId || null,
      termId: v.termId || null,
      studentId: v.studentId || null,
    },
    status: 'completed',
    row_count: built.table.rows.length,
  });
  const filename = `gradepilot-${v.kind}-${new Date().toISOString().slice(0, 10)}.${rendered.ext}`;
  const headers: Record<string, string> = {
    'Content-Type': rendered.mime,
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Cache-Control': 'no-store',
  };
  if (logError) headers['X-Export-Log'] = 'not-recorded';
  return new NextResponse(rendered.bytes as unknown as BodyInit, { headers });
}
