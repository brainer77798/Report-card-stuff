// Apex Grade Studio: teacher-issued student logins. The rules live here so the Edge Function and the tests run the same code.
//
// The storage is passed in as `store` (the Edge Function passes a service-role client; the tests pass an in-memory one):
//   store.isStudentLogin(userId)                      -> boolean: is this account itself a student login?
//   store.rosterStudent(teacherId, rosterId)          -> the roster student object, or null
//   store.findLink(teacherId, rosterId)               -> { studentUserId, loginId } or null
//   store.createStudentUser({ email, password, name, loginId })
//                                                     -> user id; throws { code: 'duplicate' } when the email exists
//   store.insertLink({ studentUserId, teacherId, rosterId, loginId })
//                                                     -> throws { code: 'conflict' } when the link already exists
//   store.setPassword(userId, password)
//   store.deleteUser(userId)
//   store.listLinkedStudents(teacherId)               -> [{ studentUserId }] (used when a teacher deletes their account)

export const STUDENT_LOGIN_ACCOUNT = 'student_login';
export const STUDENT_EMAIL_DOMAIN = 'students.invalid'; // reserved name: never receives mail; logins are created already confirmed
export const LOGIN_ID_PATTERN = /^APX-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;

const LOGIN_ID_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no I, L, O, 0 or 1: easy to read out loud
const PASSWORD_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
const PASSWORD_LENGTH = 12;
const MAX_ROSTER_ID = 64;
const MAX_ATTEMPTS = 5;

/** Uniform random index below `size` (rejection sampling, so no alphabet letter is favoured). */
function randomIndex(size, random) {
  const limit = 256 - (256 % size);
  for (;;) {
    const byte = random(1)[0];
    if (byte < limit) return byte % size;
  }
}

function randomChars(alphabet, length, random) {
  let out = '';
  for (let i = 0; i < length; i += 1) out += alphabet[randomIndex(alphabet.length, random)];
  return out;
}

/** Default random source: the Web Crypto API (available in Node and in Deno). */
export function cryptoRandom(n) {
  return globalThis.crypto.getRandomValues(new Uint8Array(n));
}

/** A login ID such as APX-7KQ2-M9WX, printed for the teacher and typed by the student. */
export function newLoginId(random = cryptoRandom) {
  return `APX-${randomChars(LOGIN_ID_ALPHABET, 4, random)}-${randomChars(LOGIN_ID_ALPHABET, 4, random)}`;
}

/** A temporary password with at least one capital, one small letter and one digit. */
export function newPassword(random = cryptoRandom) {
  for (;;) {
    const candidate = randomChars(PASSWORD_ALPHABET, PASSWORD_LENGTH, random);
    if (/[A-Z]/.test(candidate) && /[a-z]/.test(candidate) && /[0-9]/.test(candidate)) return candidate;
  }
}

/** What students type: trimmed and upper-cased, so "apx-7kq2-m9wx" works too. */
export function normalizeLoginId(value) {
  return String(value ?? '').trim().toUpperCase();
}

/** The auth e-mail behind a login ID. It exists only so the sign-in API has an identifier; no mail is sent to it. */
export function studentEmail(loginId) {
  return `${normalizeLoginId(loginId).toLowerCase()}@${STUDENT_EMAIL_DOMAIN}`;
}

function result(status, body) {
  return { status, body };
}

function fail(status, error) {
  return result(status, { success: false, error });
}

function rosterIdFrom(request) {
  const raw = request && typeof request.rosterId === 'string' ? request.rosterId.trim() : '';
  return raw.length > 0 && raw.length <= MAX_ROSTER_ID ? raw : '';
}

/**
 * Creates, resets or removes the login of one roster student of the calling teacher.
 * `caller` is the verified user id of the signed-in account; it never comes from the request body.
 */
export async function studentLoginAction(request, callerId, store, random = cryptoRandom) {
  const action = request && request.action;
  if (!['create', 'reset', 'remove'].includes(action)) {
    return fail(400, 'Choose what to do: create, reset or remove a student login.');
  }
  const rosterId = rosterIdFrom(request);
  if (!rosterId) return fail(400, 'Choose a student from your class first.');
  if (!callerId) return fail(401, 'Sign in first.');
  if (await store.isStudentLogin(callerId)) return fail(403, 'A student login cannot manage student logins.');

  // Reset and remove only need the teacher's own link, so a login can still be removed after its student left the roster.
  const link = await store.findLink(callerId, rosterId);

  if (action === 'create') {
    // a login is made only for a student who is in the teacher's saved class
    const student = await store.rosterStudent(callerId, rosterId);
    if (!student) return fail(404, 'That student is not in your class. Save the class first, then try again.');
    if (link) return fail(409, 'This student already has a login. Reset the password, or remove the login first.');
    const name = typeof student.name === 'string' ? student.name.slice(0, 120) : '';
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      const loginId = newLoginId(random);
      const password = newPassword(random);
      let studentUserId;
      try {
        studentUserId = await store.createStudentUser({ email: studentEmail(loginId), password, name, loginId });
      } catch (err) {
        if (err && err.code === 'duplicate') continue; // this login ID is already taken: draw another
        throw err;
      }
      try {
        await store.insertLink({ studentUserId, teacherId: callerId, rosterId, loginId });
      } catch (err) {
        await store.deleteUser(studentUserId); // never leave a login behind without its link
        if (err && err.code === 'conflict') return fail(409, 'This student already has a login. Refresh the class and try again.');
        throw err;
      }
      return result(200, { success: true, loginId, password, name });
    }
    return fail(503, 'Could not create a login right now. Please try again.');
  }

  if (!link) return fail(404, 'This student does not have a login yet.');

  if (action === 'reset') {
    const password = newPassword(random);
    await store.setPassword(link.studentUserId, password);
    return result(200, { success: true, loginId: link.loginId, password });
  }

  await store.deleteUser(link.studentUserId);
  return result(200, { success: true, removed: true, loginId: link.loginId });
}

/** Deletes every student login a teacher created. Called before the teacher's own account is deleted. */
export async function removeStudentLoginsOf(teacherId, store) {
  const linked = await store.listLinkedStudents(teacherId);
  for (const row of linked) {
    await store.deleteUser(row.studentUserId);
  }
  return linked.length;
}
