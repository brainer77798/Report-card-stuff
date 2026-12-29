// Apex Grade Studio: the service-role storage behind the student-login rules (_shared/student-logins.mjs).
// It runs only on the server. `admin` is the service-role client that withSupabase() gives every function (ctx.supabaseAdmin).
// The rules check who is calling; this file only reads and writes what the rules ask for.

function failure(message: string, code: string) {
  return Object.assign(new Error(message), { code });
}

export function makeStudentStore(admin: any) {
  return {
    async isStudentLogin(userId: string): Promise<boolean> {
      const { data, error } = await admin.auth.admin.getUserById(userId);
      if (error) throw new Error(error.message);
      return data?.user?.app_metadata?.account_type === 'student_login';
    },

    async rosterStudent(teacherId: string, rosterId: string): Promise<any | null> {
      const { data, error } = await admin.from('workspaces').select('data').eq('user_id', teacherId).maybeSingle();
      if (error) throw new Error(error.message);
      const students = data?.data?.classData?.students;
      if (!Array.isArray(students)) return null;
      return students.find((s: any) => s && s.id === rosterId) ?? null;
    },

    async findLink(teacherId: string, rosterId: string): Promise<{ studentUserId: string; loginId: string } | null> {
      const { data, error } = await admin
        .from('student_logins')
        .select('student_user_id, login_id')
        .eq('teacher_id', teacherId)
        .eq('roster_id', rosterId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data ? { studentUserId: data.student_user_id, loginId: data.login_id } : null;
    },

    async createStudentUser({ email, password, name, loginId }: { email: string; password: string; name: string; loginId: string }): Promise<string> {
      const { data, error } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true, // a student login is confirmed at creation: there is no mailbox to confirm
        app_metadata: { account_type: 'student_login' },
        user_metadata: { role: 'student', name, login_id: loginId },
      });
      if (error) {
        const duplicate = error.code === 'email_exists' || /already|registered/i.test(error.message ?? '');
        throw failure(error.message ?? 'Could not create the login.', duplicate ? 'duplicate' : 'failed');
      }
      return data.user.id;
    },

    async insertLink({ studentUserId, teacherId, rosterId, loginId }: { studentUserId: string; teacherId: string; rosterId: string; loginId: string }): Promise<void> {
      const { error } = await admin.from('student_logins').insert({
        student_user_id: studentUserId,
        teacher_id: teacherId,
        roster_id: rosterId,
        login_id: loginId,
      });
      if (error) throw failure(error.message, error.code === '23505' ? 'conflict' : 'failed');
    },

    async setPassword(userId: string, password: string): Promise<void> {
      const { error } = await admin.auth.admin.updateUserById(userId, { password });
      if (error) throw new Error(error.message);
    },

    async deleteUser(userId: string): Promise<void> {
      const { error } = await admin.auth.admin.deleteUser(userId);
      if (error && !/not.?found/i.test(error.message ?? '')) throw new Error(error.message);
    },

    async listLinkedStudents(teacherId: string): Promise<Array<{ studentUserId: string }>> {
      const { data, error } = await admin.from('student_logins').select('student_user_id').eq('teacher_id', teacherId);
      if (error) throw new Error(error.message);
      return (data ?? []).map((row: any) => ({ studentUserId: row.student_user_id }));
    },
  };
}
