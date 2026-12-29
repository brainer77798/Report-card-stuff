// Apex Grade Studio: deletes the signed-in user's own cloud account.
//
// withSupabase (from @supabase/server) checks the caller's JWT and gives the handler a service client (ctx.supabaseAdmin)
// that exists only on the server. Who is deleted comes from the verified token (ctx.userClaims.id), never from the body.
//
// Deploy:  supabase functions deploy delete-account
// Optional: supabase secrets set APP_ORIGIN=https://your-app.example.edu   (restricts browser calls to your app)
// A teacher's account also deletes the student logins that teacher created (the student accounts are separate users,
// which a database cascade cannot remove). Those are removed first, so a retry after a failure finds what is left.
import { withSupabase } from 'npm:@supabase/server@1';
import { removeStudentLoginsOf } from '../_shared/student-logins.mjs';
import { makeStudentStore } from '../_shared/student-store.ts';

const allowedOrigin = Deno.env.get('APP_ORIGIN') ?? '*';

export default {
  fetch: withSupabase({ auth: 'user', cors: { origin: allowedOrigin } }, async (_req: Request, ctx: any) => {
    const userId: string | undefined = ctx?.userClaims?.id;
    if (!userId) {
      return Response.json({ success: false, error: 'Sign in first.' }, { status: 401 });
    }
    try {
      await removeStudentLoginsOf(userId, makeStudentStore(ctx.supabaseAdmin));
    } catch (err) {
      console.error('delete-account: could not remove student logins of', userId, (err as Error).message);
      return Response.json({ success: false, error: 'The account could not be deleted. Please try again.' }, { status: 500 });
    }
    const { error } = await ctx.supabaseAdmin.auth.admin.deleteUser(userId);
    if (error) {
      console.error('delete-account: could not delete user', userId, error.message);
      return Response.json({ success: false, error: 'The account could not be deleted. Please try again.' }, { status: 500 });
    }
    return Response.json({ success: true });
  }),
};
