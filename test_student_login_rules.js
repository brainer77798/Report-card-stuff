/**
 * Tests the rules behind teacher-issued student logins (supabase/functions/_shared/student-logins.mjs).
 * The same rules run inside the student-logins and delete-account Edge Functions. Here the storage is an in-memory
 * stand-in that behaves like the database and Supabase Auth (links go with their student account, duplicates are refused).
 */

const assert = require('assert');
const path = require('path');

const LOGIC = path.join(__dirname, 'supabase', 'functions', '_shared', 'student-logins.mjs');

const TEACHER = 'teacher-a';
const OTHER_TEACHER = 'teacher-b';
const CLASS_OF = {
  [TEACHER]: [
    { id: 'std_ada', name: 'Ada Lovelace', rollNo: '1', subjects: [] },
    { id: 'std_alan', name: 'Alan Turing', rollNo: '2', subjects: [] },
  ],
  [OTHER_TEACHER]: [{ id: 'std_ada', name: 'Another Ada', rollNo: '1', subjects: [] }],
};

/** An in-memory stand-in for the service-role storage: links are removed when their student account is deleted. */
function memoryStore(classes = CLASS_OF) {
  const users = new Map();
  const links = [];
  let counter = 0;
  const store = {
    users,
    links,
    async isStudentLogin(userId) {
      return users.get(userId)?.app_metadata?.account_type === 'student_login';
    },
    async rosterStudent(teacherId, rosterId) {
      return (classes[teacherId] || []).find((s) => s.id === rosterId) || null;
    },
    async findLink(teacherId, rosterId) {
      const link = links.find((l) => l.teacherId === teacherId && l.rosterId === rosterId);
      return link ? { studentUserId: link.studentUserId, loginId: link.loginId } : null;
    },
    async createStudentUser({ email, password, name, loginId }) {
      if ([...users.values()].some((u) => u.email === email)) {
        throw Object.assign(new Error('A user with this email address has already been registered'), { code: 'duplicate' });
      }
      counter += 1;
      const id = `student-${counter}`;
      users.set(id, {
        id,
        email,
        password,
        email_confirmed: true,
        app_metadata: { account_type: 'student_login' },
        user_metadata: { role: 'student', name, login_id: loginId },
      });
      return id;
    },
    async insertLink({ studentUserId, teacherId, rosterId, loginId }) {
      if (links.some((l) => l.teacherId === teacherId && l.rosterId === rosterId)) {
        throw Object.assign(new Error('duplicate key value violates unique constraint'), { code: 'conflict' });
      }
      links.push({ studentUserId, teacherId, rosterId, loginId });
    },
    async setPassword(userId, password) {
      users.get(userId).password = password;
    },
    async deleteUser(userId) {
      users.delete(userId);
      for (let i = links.length - 1; i >= 0; i -= 1) {
        if (links[i].studentUserId === userId) links.splice(i, 1);
      }
    },
    async listLinkedStudents(teacherId) {
      return links.filter((l) => l.teacherId === teacherId).map((l) => ({ studentUserId: l.studentUserId }));
    },
  };
  return store;
}

async function main() {
  const logic = await import(LOGIC);
  const { studentLoginAction, removeStudentLoginsOf, newLoginId, newPassword, normalizeLoginId, studentEmail, LOGIN_ID_PATTERN } = logic;

  // ------------------------------------------------------------ IDs and passwords
  for (let i = 0; i < 200; i += 1) {
    const id = newLoginId();
    assert.match(id, LOGIN_ID_PATTERN, `a login ID has the APX-XXXX-XXXX form: ${id}`);
    assert.doesNotMatch(id, /[0O1I]/, 'login IDs never use 0, O, 1 or I (easy to misread)');
    const password = newPassword();
    assert.strictEqual(password.length, 12);
    assert.match(password, /[A-Z]/);
    assert.match(password, /[a-z]/);
    assert.match(password, /[0-9]/);
  }
  assert.strictEqual(normalizeLoginId('  apx-7kq2-m9wx '), 'APX-7KQ2-M9WX', 'students may type it in lower case');
  assert.strictEqual(studentEmail('APX-7KQ2-M9WX'), 'apx-7kq2-m9wx@students.invalid', 'the sign-in e-mail is derived from the login ID');
  // a fixed random source gives the same login ID every time (the IDs really come from the chosen random source)
  const fixed = () => (n) => new Uint8Array(n).fill(0);
  assert.strictEqual(newLoginId(fixed()), 'APX-AAAA-AAAA');
  console.log('✓ Login IDs and temporary passwords have the right shape, and typed IDs are normalized.');

  // ------------------------------------------------------------ create
  let store = memoryStore();
  const created = await studentLoginAction({ action: 'create', rosterId: 'std_ada' }, TEACHER, store);
  assert.strictEqual(created.status, 200);
  assert.strictEqual(created.body.success, true);
  assert.match(created.body.loginId, LOGIN_ID_PATTERN);
  assert.strictEqual(created.body.name, 'Ada Lovelace');
  assert.strictEqual(created.body.password.length, 12, 'the teacher receives the temporary password once');
  assert.strictEqual(store.links.length, 1);
  assert.strictEqual(Object.keys(store.links[0]).includes('password'), false, 'no password is kept with the link');
  const account = [...store.users.values()][0];
  assert.strictEqual(account.email, studentEmail(created.body.loginId));
  assert.strictEqual(account.email_confirmed, true, 'the login is confirmed at creation: there is no mailbox to confirm');
  assert.strictEqual(account.app_metadata.account_type, 'student_login');
  assert.strictEqual(account.password, created.body.password, 'the login works with the password the teacher was shown');
  console.log('✓ A teacher creates a login for a roster student; the login is confirmed and marked as a student login.');

  const again = await studentLoginAction({ action: 'create', rosterId: 'std_ada' }, TEACHER, store);
  assert.strictEqual(again.status, 409, 'a student has at most one login');
  assert.match(again.body.error, /already has a login/);

  // ------------------------------------------------------------ only the teacher's own roster
  const otherRoster = await studentLoginAction({ action: 'create', rosterId: 'std_alan' }, OTHER_TEACHER, store);
  assert.strictEqual(otherRoster.status, 404, 'a teacher cannot create a login for another teacher’s student');
  const unknown = await studentLoginAction({ action: 'create', rosterId: 'std_nobody' }, TEACHER, store);
  assert.strictEqual(unknown.status, 404, 'a student who is not saved in the class gets no login');
  assert.strictEqual(store.users.size, 1, 'refused requests create nothing');
  console.log('✓ A teacher can only create logins for students in their own saved class.');

  // ------------------------------------------------------------ request checks
  assert.strictEqual((await studentLoginAction({ action: 'destroy', rosterId: 'std_ada' }, TEACHER, store)).status, 400);
  assert.strictEqual((await studentLoginAction({ action: 'create' }, TEACHER, store)).status, 400, 'a roster student is required');
  assert.strictEqual((await studentLoginAction({ action: 'create', rosterId: '   ' }, TEACHER, store)).status, 400);
  assert.strictEqual((await studentLoginAction({ action: 'create', rosterId: 'x'.repeat(65) }, TEACHER, store)).status, 400);
  assert.strictEqual((await studentLoginAction({ action: 'create', rosterId: 'std_alan' }, null, store)).status, 401, 'signed-out callers are refused');
  assert.strictEqual((await studentLoginAction(null, TEACHER, store)).status, 400);
  console.log('✓ Bad requests (unknown action, missing or oversized roster ID, signed out) are refused with a clear status.');

  // a student login cannot manage logins, even for the class it belongs to
  const studentAccount = [...store.users.keys()][0];
  const byStudent = await studentLoginAction({ action: 'create', rosterId: 'std_alan' }, studentAccount, store);
  assert.strictEqual(byStudent.status, 403, 'a student login cannot create other logins');
  console.log('✓ A student login cannot manage logins.');

  // ------------------------------------------------------------ reset
  const oldPassword = store.users.get(studentAccount).password;
  const reset = await studentLoginAction({ action: 'reset', rosterId: 'std_ada' }, TEACHER, store);
  assert.strictEqual(reset.status, 200);
  assert.strictEqual(reset.body.loginId, created.body.loginId, 'a reset keeps the same login ID');
  assert.notStrictEqual(reset.body.password, oldPassword, 'a reset issues a new temporary password');
  assert.strictEqual(store.users.get(studentAccount).password, reset.body.password);
  assert.strictEqual((await studentLoginAction({ action: 'reset', rosterId: 'std_alan' }, TEACHER, store)).status, 404, 'no login to reset');
  console.log('✓ A reset gives a new temporary password and keeps the login ID.');

  // ------------------------------------------------------------ remove, then create again
  const removed = await studentLoginAction({ action: 'remove', rosterId: 'std_ada' }, TEACHER, store);
  assert.strictEqual(removed.status, 200);
  assert.strictEqual(store.users.size, 0, 'removing a login deletes the student account');
  assert.strictEqual(store.links.length, 0, 'and its link');
  assert.strictEqual((await studentLoginAction({ action: 'remove', rosterId: 'std_ada' }, TEACHER, store)).status, 404);
  const recreated = await studentLoginAction({ action: 'create', rosterId: 'std_ada' }, TEACHER, store);
  assert.strictEqual(recreated.status, 200, 'after a removal the student can get a new login');
  console.log('✓ Removing a login deletes the student account and its link; a new login can be created afterwards.');

  // a student removed from the class can still have their login reset and removed (no orphan login is left behind)
  store = memoryStore();
  await studentLoginAction({ action: 'create', rosterId: 'std_ada' }, TEACHER, store);
  store.rosterStudent = async () => null;
  assert.strictEqual((await studentLoginAction({ action: 'reset', rosterId: 'std_ada' }, TEACHER, store)).status, 200);
  assert.strictEqual((await studentLoginAction({ action: 'remove', rosterId: 'std_ada' }, TEACHER, store)).status, 200);
  assert.strictEqual(store.users.size, 0);
  assert.strictEqual((await studentLoginAction({ action: 'create', rosterId: 'std_ada' }, TEACHER, store)).status, 404, 'but a new login needs the student in the class');
  console.log('✓ A login can be reset or removed after its student has left the class; a new one needs the student in the class.');

  // ------------------------------------------------------------ login ID collisions are retried, and only a few times
  store = memoryStore();
  const original = store.createStudentUser;
  let failures = 0;
  store.createStudentUser = async (args) => {
    if (failures < 2) {
      failures += 1;
      throw Object.assign(new Error('already registered'), { code: 'duplicate' });
    }
    return original(args);
  };
  const retried = await studentLoginAction({ action: 'create', rosterId: 'std_ada' }, TEACHER, store);
  assert.strictEqual(retried.status, 200, 'a taken login ID is replaced by a new one');
  assert.strictEqual(failures, 2);
  store.createStudentUser = async () => {
    throw Object.assign(new Error('already registered'), { code: 'duplicate' });
  };
  const gaveUp = await studentLoginAction({ action: 'create', rosterId: 'std_alan' }, TEACHER, store);
  assert.strictEqual(gaveUp.status, 503, 'after several clashes the teacher is asked to try again');
  console.log('✓ A login ID that is already taken is replaced; repeated clashes stop with a retry message.');

  // ------------------------------------------------------------ a link that cannot be saved leaves no login behind
  // the teacher's view had no login yet, but another request created one first: the insert is refused
  store = memoryStore();
  store.links.push({ studentUserId: 'existing', teacherId: TEACHER, rosterId: 'std_ada', loginId: 'APX-AAAA-BBBB' });
  store.findLink = async () => null;
  const beforeUsers = store.users.size;
  const clash = await studentLoginAction({ action: 'create', rosterId: 'std_ada' }, TEACHER, store);
  assert.strictEqual(clash.status, 409, 'a link that appeared meanwhile is reported, not duplicated');
  assert.strictEqual(store.users.size, beforeUsers, 'and no orphan student account is left behind');
  console.log('✓ If the link cannot be saved, the new student account is deleted again.');

  // ------------------------------------------------------------ deleting a teacher removes the logins they created
  store = memoryStore();
  await studentLoginAction({ action: 'create', rosterId: 'std_ada' }, TEACHER, store);
  await studentLoginAction({ action: 'create', rosterId: 'std_alan' }, TEACHER, store);
  await studentLoginAction({ action: 'create', rosterId: 'std_ada' }, OTHER_TEACHER, store);
  const cleared = await removeStudentLoginsOf(TEACHER, store);
  assert.strictEqual(cleared, 2);
  assert.strictEqual(store.users.size, 1, 'only the other teacher’s student login remains');
  assert.strictEqual(store.links.length, 1);
  assert.strictEqual(store.links[0].teacherId, OTHER_TEACHER);
  console.log('✓ Deleting a teacher removes the student logins that teacher created, and no one else’s.');

  console.log('\nStudent login rules passed.');
}

main().catch((err) => {
  console.error('Student login rules test FAILED:', err);
  process.exit(1);
});
