// Apex Grade Studio: teacher-issued student logins (create, reset or remove the login of one roster student).
//
// The caller is the signed-in teacher, taken from the verified JWT. The body says what to do and which roster student;
// it never says who the teacher is. A generated password is returned once, to the teacher, and never stored in plain text.
//
// Deploy:   supabase functions deploy student-logins
// Optional: supabase secrets set APP_ORIGIN=https://your-app.example.edu   (restricts browser calls to your app)
import { withSupabase } from 'npm:@supabase/server@1';
import { studentLoginAction } from '../_shared/student-logins.mjs';
import { makeStudentStore } from '../_shared/student-store.ts';

const allowedOrigin = Deno.env.get('APP_ORIGIN') ?? '*';

export default {
  fetch: withSupabase({ auth: 'user', cors: { origin: allowedOrigin } }, async (req: Request, ctx: any) => {
    const callerId: string | undefined = ctx?.userClaims?.id;
    if (!callerId) {
      return Response.json({ success: false, error: 'Sign in first.' }, { status: 401 });
    }
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return Response.json({ success: false, error: 'Send the request as JSON.' }, { status: 400 });
    }
    try {
      const { status, body: out } = await studentLoginAction(body, callerId, makeStudentStore(ctx.supabaseAdmin));
      return Response.json(out, { status });
    } catch (err) {
      console.error('student-logins: could not change the login for', callerId, (err as Error).message);
      return Response.json({ success: false, error: 'The login could not be changed. Please try again.' }, { status: 500 });
    }
  }),
};
