/**
 * Browser-level tests for the web app (the real index.html in a DOM), against the fake Supabase project.
 *
 * Sign-in is required. Accounts, e-mailed links, password recovery and the account's workspace all go through the
 * same code paths as the live app; the fake sends no e-mail and makes no network calls. An e-mailed link is opened
 * the way a click on it does: a fresh load of the site with ?token_hash=...&type=... in the address bar.
 */

const assert = require('assert');
let JSDOM, ResourceLoader;
try {
  ({ JSDOM, ResourceLoader } = require('jsdom'));
} catch (e) {
  console.log('- Web UI test skipped: jsdom is not installed (run `npm install`).');
  process.exit(0);
}
const fs = require('fs');
const path = require('path');
const createFakeSupabase = require('./fake-supabase.js');

const ROOT = __dirname;
const ORIGIN = 'http://localhost:3000/';
// The shipped config points at the real project. The UI tests never reach it: they load an empty config and
// enable the fake explicitly (boot option `cloud`).
const TEST_CLOUD_CONFIG = "window.APEX_SUPABASE_CONFIG = { url: '', publishableKey: '' };";
const FAKE_CLOUD_CONFIG = "window.APEX_SUPABASE_CONFIG = { url: 'https://demo-project.supabase.co', publishableKey: 'sb_publishable_test_key' };";
// The vendored SDK is replaced by a stand-in that hands the app the fake project's client factory
const FAKE_SDK = 'window.supabase = { createClient: window.__apexTestCreateClient };';
const cloudConfig = { url: 'https://demo-project.supabase.co', publishableKey: 'sb_publishable_test_key' };

class LocalOnly extends ResourceLoader {
  constructor(cloud) {
    super();
    this.cloud = !!cloud;
  }

  fetch(url) {
    if (url.startsWith(ORIGIN) && url.endsWith('/js/supabase-config.js')) {
      return Promise.resolve(Buffer.from(this.cloud ? FAKE_CLOUD_CONFIG : TEST_CLOUD_CONFIG));
    }
    if (url.startsWith(ORIGIN) && url.endsWith('/js/vendor/supabase.umd.js') && this.cloud) {
      return Promise.resolve(Buffer.from(FAKE_SDK));
    }
    if (url.startsWith(ORIGIN)) {
      try {
        return Promise.resolve(fs.readFileSync(path.join(ROOT, decodeURIComponent(url.slice(ORIGIN.length).split('?')[0]))));
      } catch (e) {
        return Promise.resolve(Buffer.from(''));
      }
    }
    return Promise.resolve(Buffer.from(''));
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const visible = (el) => el.style.display !== 'none';
const noNetwork = async () => { throw new Error('the app must not call the network in this test'); };

// options.cloud: the fake project (api) the app talks to; options.query: the address bar, e.g. an e-mailed link
async function boot(fetchImpl = noNetwork, preload, options = {}) {
  const dom = new JSDOM(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), {
    url: ORIGIN + (options.query || ''),
    runScripts: 'dangerously',
    resources: new LocalOnly(options.cloud),
    pretendToBeVisual: true,
    beforeParse(w) {
      Object.defineProperty(w, 'crypto', { value: require('crypto').webcrypto, configurable: true });
      w.TextEncoder = TextEncoder;
      w.fetch = fetchImpl;
      w.alert = () => {};
      w.confirm = () => true;
      w.print = () => {};
      w.HTMLCanvasElement.prototype.getContext = () => null;
      w.__errors = [];
      w.addEventListener('error', (e) => w.__errors.push(e.message));
      if (options.cloud) w.__apexTestCreateClient = options.cloud.createClient;
      if (preload) preload(w);
    }
  });
  await new Promise((resolve) => (dom.window.document.readyState === 'complete' ? resolve() : dom.window.addEventListener('load', resolve)));
  await sleep(150);
  return dom;
}

function fire(w, el, type = 'submit') {
  el.dispatchEvent(new w.Event(type, { bubbles: true, cancelable: true }));
}

async function signUp(w, email, name = 'Real Person') {
  const d = w.document;
  d.getElementById('auth-tab-signup').click();
  d.getElementById('signup-name').value = name;
  d.getElementById('signup-email').value = email;
  d.getElementById('signup-role').value = 'faculty';
  d.getElementById('signup-password').value = 'SecurePassword123!';
  d.getElementById('signup-confirm-password').value = 'SecurePassword123!';
  fire(w, d.getElementById('signup-form'));
  await sleep(300);
}

async function signInWith(w, email, password) {
  const d = w.document;
  d.getElementById('auth-tab-signin')?.click();
  d.getElementById('signin-email').value = email;
  d.getElementById('signin-password').value = password;
  fire(w, d.getElementById('signin-form'));
  await sleep(600);
}

// Opens the e-mailed link as a click on it does: a fresh load of the site with the link in the address bar
async function openLink(api, email, kind = 'signup', token) {
  const mailToken = token || latest(api, email, kind).token;
  const type = kind === 'recovery' ? 'recovery' : 'email';
  return boot(api.fetch, null, { cloud: api, query: `?token_hash=${mailToken}&type=${type}` });
}

const alertText = (d) => d.getElementById('auth-alert-box').textContent;
const latest = (api, to, type) => {
  const mail = api.mailbox.filter((m) => m.to === to && (!type || m.type === type)).pop();
  assert.ok(mail, `no ${type || ''} e-mail was sent to ${to}`);
  return mail;
};

(async () => {
  // ---------------------------------------------------------------- nobody uses the app without signing in
  {
    const dom = await boot();
    const w = dom.window;
    const d = w.document;
    assert.ok(d.getElementById('auth-modal').classList.contains('active'), 'the sign-in dialog opens first');
    assert.strictEqual(d.getElementById('close-auth-modal-btn').style.display, 'none', 'it cannot be closed while signed out');
    d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.ok(d.getElementById('auth-modal').classList.contains('active'), 'Escape does not get past the sign-in');
    assert.strictEqual(d.getElementById('user-name-disp').textContent, 'Not signed in');
    assert.ok(visible(d.getElementById('cloud-config-banner')), 'without a project the app says so');
    assert.strictEqual(d.getElementById('demo-login-faculty'), null, 'no demo sign-in exists');
    const text = d.body.textContent;
    assert.doesNotMatch(text, /Password123|Alexander Chen|Demo mode|Delivery Center|sample dataset/i, 'no demo wording anywhere');
    assert.deepStrictEqual(w.__errors, [], 'no script errors: ' + w.__errors.join(' | '));
    dom.window.close();
    console.log('✓ Web UI: sign-in is required; the dialog cannot be skipped; no demo sign-in or demo wording.');
  }

  // ---------------------------------------------------------------- sign-up, the e-mailed link, blank workspace, saved to the account
  {
    const api = createFakeSupabase();
    const first = await boot(api.fetch, null, { cloud: api });
    const pending = first.window.document;
    await signUp(first.window, 'new.teacher@school.edu');
    assert.ok(visible(pending.getElementById('auth-sub-otp')), 'the "check your email" screen opens after sign-up');
    assert.strictEqual(pending.querySelectorAll('.otp-box').length, 0, 'there are no code boxes');
    assert.strictEqual(pending.getElementById('otp-demo-hint-box'), null, 'there is no on-screen code at all');
    assert.match(pending.getElementById('otp-instruction-text').textContent, /confirmation link/, 'the page says a link was sent');
    assert.ok(!/\b\d{6}\b/.test(pending.getElementById('otp-instruction-text').textContent), 'no code is printed in the page');
    assert.strictEqual(api.users.get('new.teacher@school.edu').confirmed, false, 'the account is not confirmed before the link is opened');
    first.window.close();

    // the link in the e-mail opens the site and confirms the account
    const dom = await openLink(api, 'new.teacher@school.edu', 'signup');
    const w = dom.window;
    const d = w.document;
    assert.strictEqual(w.location.search, '', 'the link leaves the address bar at once');
    assert.strictEqual(d.getElementById('dd-user-email').textContent, 'new.teacher@school.edu');
    assert.ok(!d.getElementById('auth-modal').classList.contains('active'));
    assert.strictEqual(d.getElementById('cohort-count').textContent, '0', 'a new account starts with no students');
    assert.strictEqual(d.getElementById('cohort-avg').textContent, '—');
    assert.strictEqual(d.getElementById('live-gpa').textContent, '—');
    assert.match(d.getElementById('roster-table-body').textContent, /No students yet/);
    const created = api.users.get('new.teacher@school.edu');
    assert.deepStrictEqual(api.workspaces.get(created.id), {}, 'the account has its own empty workspace row from the moment it is created');
    assert.strictEqual(d.getElementById('cohort-count').textContent, '0', 'and the empty row shows no students');

    d.getElementById('student-name').value = 'Ada Lovelace';
    fire(w, d.getElementById('student-name'), 'input');
    await sleep(900);
    assert.strictEqual(d.getElementById('cohort-count').textContent, '1', 'typing a name adds the student');
    assert.match(d.getElementById('save-status-indicator').textContent, /Saved to your account/);
    const saved = [...api.workspaces.values()][0];
    assert.strictEqual(saved.classData.students[0].name, 'Ada Lovelace', 'the workspace is in the account row');
    assert.deepStrictEqual(Object.keys(w.localStorage).filter((k) => k.startsWith('gradeapp_sandbox')), [], 'nothing is kept only in this browser');

    d.getElementById('menu-sign-out').click();
    await sleep(400);
    assert.ok(d.getElementById('auth-modal').classList.contains('active'), 'signed out: the dialog returns');
    assert.strictEqual(d.getElementById('cohort-count').textContent, '0', 'the signed-out screen shows no account data');

    // a link works once: opening the same link again is refused
    const used = latest(api, 'new.teacher@school.edu', 'signup').token;
    const reopened = await openLink(api, 'new.teacher@school.edu', 'signup', used);
    assert.match(alertText(reopened.window.document), /invalid, has expired, or has already been used/);
    assert.ok(reopened.window.document.getElementById('auth-modal').classList.contains('active'), 'a used link does not sign anyone in');
    reopened.window.close();

    await signInWith(w, 'new.teacher@school.edu', 'SecurePassword123!');
    assert.strictEqual(d.getElementById('cohort-count').textContent, '1', 'signing in again brings the saved student back');
    assert.deepStrictEqual(w.__errors, [], 'no script errors: ' + w.__errors.join(' | '));
    w.close();
    console.log('✓ Web UI: the e-mailed link confirms the account and opens a blank workspace; typed students are saved; a link works once.');
  }

  // ---------------------------------------------------------------- failures are shown, never hidden
  {
    const api = createFakeSupabase();
    api.seedUser('owner@school.edu', 'Owner-Pass-1', { full_name: 'Olu Owner', role: 'faculty', school: 'Apex' });
    const dom = await boot(api.fetch, null, { cloud: api });
    const w = dom.window;
    const d = w.document;
    api.restFailure = 500;
    await signInWith(w, 'owner@school.edu', 'Owner-Pass-1');
    assert.ok(d.getElementById('auth-modal').classList.contains('active'), 'a workspace that cannot be loaded does not open');
    assert.match(alertText(d), /could not be|not set up|Network/, alertText(d));
    assert.notStrictEqual(d.getElementById('dd-user-email').textContent, 'owner@school.edu', 'and nothing is shown as loaded');
    api.restFailure = 0;
    await signInWith(w, 'owner@school.edu', 'Owner-Pass-1');
    assert.strictEqual(d.getElementById('dd-user-email').textContent, 'owner@school.edu');
    d.getElementById('student-name').value = 'Pat';
    fire(w, d.getElementById('student-name'), 'input');
    api.restFailure = 500;
    await sleep(900);
    assert.match(d.getElementById('save-status-indicator').textContent, /Not saved/, 'a failed save is said out loud');
    api.restFailure = 0;
    dom.window.close();
    console.log('✓ Web UI: a workspace that cannot load does not open, and a failed save says so.');
  }

  // ---------------------------------------------------------------- privacy between accounts
  {
    const api = createFakeSupabase();
    const first = await boot(api.fetch, null, { cloud: api });
    await signUp(first.window, 'first.teacher@school.edu');
    first.window.close();
    const dom = await openLink(api, 'first.teacher@school.edu', 'signup');
    const w = dom.window;
    const d = w.document;
    d.getElementById('student-name').value = 'Only Mine';
    fire(w, d.getElementById('student-name'), 'input');
    await sleep(900);
    d.getElementById('menu-sign-out').click();
    await sleep(400);
    await signUp(w, 'second.teacher@school.edu', 'Second Teacher');
    const second = await openLink(api, 'second.teacher@school.edu', 'signup');
    const d2 = second.window.document;
    assert.strictEqual(d2.getElementById('cohort-count').textContent, '0', 'another account never sees the first workspace');
    assert.doesNotMatch(d2.body.textContent, /Only Mine/);
    second.window.close();
    w.close();
    console.log('✓ Web UI: each account sees only its own workspace.');
  }

  // ---------------------------------------------------------------- forgot password: the same answer for any address, then the e-mailed reset link
  {
    const api = createFakeSupabase({ resendIntervalMs: 0 });
    api.seedUser('tia@school.edu', 'Old-Pass-1', { full_name: 'Tia Teacher', role: 'faculty', school: 'Apex' });
    const dom = await boot(api.fetch, null, { cloud: api });
    const w = dom.window;
    const d = w.document;
    d.getElementById('link-forgot-password').click();
    d.getElementById('forgot-email').value = 'nobody@school.edu';
    fire(w, d.getElementById('forgot-form'));
    await sleep(300);
    assert.match(d.getElementById('otp-instruction-text').textContent, /If an account exists with this email address/);
    assert.strictEqual(api.mailbox.filter((m) => m.to === 'nobody@school.edu').length, 0, 'no e-mail for an unknown address');
    d.getElementById('btn-otp-change-email').click();
    d.getElementById('forgot-email').value = 'tia@school.edu';
    fire(w, d.getElementById('forgot-form'));
    await sleep(300);
    assert.match(d.getElementById('otp-instruction-text').textContent, /If an account exists with this email address/);
    dom.window.close();

    // a link that was never sent is refused, and the page goes back to the reset request
    const bad = await openLink(api, 'tia@school.edu', 'recovery', '0'.repeat(64));
    assert.match(alertText(bad.window.document), /invalid, has expired, or has already been used/);
    assert.ok(visible(bad.window.document.getElementById('auth-sub-forgot')), 'a refused link goes back to the reset request');
    bad.window.close();

    // the e-mailed reset link opens the new-password step
    const opened = await openLink(api, 'tia@school.edu', 'recovery');
    const w2 = opened.window;
    const d2 = w2.document;
    assert.strictEqual(w2.location.search, '', 'the reset link leaves the address bar at once');
    assert.ok(visible(d2.getElementById('auth-sub-reset')), 'the reset link opens the new-password step');
    const set = (a, b) => { d2.getElementById('reset-new-password').value = a; d2.getElementById('reset-confirm-password').value = b; };
    set('New-Pass-2', 'New-Pass-3');
    fire(w2, d2.getElementById('reset-password-form'));
    await sleep(200);
    assert.match(alertText(d2), /do not match/);
    set('onlyletters', 'onlyletters');
    fire(w2, d2.getElementById('reset-password-form'));
    await sleep(200);
    assert.match(alertText(d2), /letter and one number/);
    assert.strictEqual(api.users.get('tia@school.edu').password, 'Old-Pass-1', 'nothing changed yet');
    set('New-Pass-2', 'New-Pass-2');
    fire(w2, d2.getElementById('reset-password-form'));
    await sleep(400);
    assert.ok(visible(d2.getElementById('auth-sub-signin')), 'back to sign in');
    assert.strictEqual(d2.getElementById('signin-email').value, 'tia@school.edu');
    await signInWith(w2, 'tia@school.edu', 'Old-Pass-1');
    assert.match(alertText(d2), /incorrect/);
    await signInWith(w2, 'tia@school.edu', 'New-Pass-2');
    assert.strictEqual(d2.getElementById('dd-user-email').textContent, 'tia@school.edu');
    assert.deepStrictEqual(w2.__errors, [], 'no script errors: ' + w2.__errors.join(' | '));
    w2.close();
    console.log('✓ Web UI: forgot password gives the same answer for any address; the reset link opens the password step; the password changes only after the link.');
  }

  // ---------------------------------------------------------------- a reload in the middle of a reset
  {
    const api = createFakeSupabase({ resendIntervalMs: 0 });
    api.seedUser('tia@school.edu', 'Old-Pass-1', { full_name: 'Tia Teacher', role: 'faculty' });
    const dom = await boot(api.fetch, (w0) => { w0.sessionStorage.setItem('apex_cloud_recovery_email', 'tia@school.edu'); }, { cloud: api });
    const d = dom.window.document;
    assert.ok(d.getElementById('auth-modal').classList.contains('active'));
    assert.ok(visible(d.getElementById('auth-sub-reset')), 'a reload in the middle of a reset resumes at the new-password step');
    assert.strictEqual(d.getElementById('user-name-disp').textContent, 'Not signed in', 'and it does not sign the user in');
    dom.window.close();
    console.log('✓ Web UI: a reload during a password reset cannot skip the reset link.');
  }

  // ---------------------------------------------------------------- account actions
  {
    const api = createFakeSupabase({ resendIntervalMs: 0 });
    api.seedUser('owner@school.edu', 'Owner-Pass-1', { full_name: 'Olu Owner', role: 'faculty', school: 'Apex' });
    const dom = await boot(api.fetch, null, { cloud: api });
    const w = dom.window;
    const d = w.document;
    await signInWith(w, 'owner@school.edu', 'Owner-Pass-1');
    assert.match(d.getElementById('user-name-disp').textContent, /Olu/);
    assert.strictEqual(d.getElementById('menu-delete-account').style.display, '', 'a cloud account can be deleted');

    d.getElementById('menu-change-password').click();
    const fillChange = (current, next) => {
      d.getElementById('change-current-password').value = current;
      d.getElementById('change-new-password').value = next;
      d.getElementById('change-confirm-password').value = next;
      fire(w, d.getElementById('change-password-form'));
    };
    fillChange('Wrong-Pass-9', 'Owner-Pass-2');
    await sleep(300);
    assert.match(alertText(d), /current password is incorrect/);
    fillChange('Owner-Pass-1', 'Owner-Pass-2');
    await sleep(400);
    assert.ok(!d.getElementById('auth-modal').classList.contains('active'), 'the dialog closes after the change');

    d.getElementById('menu-sign-out').click();
    await sleep(300);
    await signInWith(w, 'owner@school.edu', 'Owner-Pass-2');
    assert.match(d.getElementById('user-name-disp').textContent, /Olu/, 'the new password works');

    d.getElementById('menu-delete-account').click();
    d.getElementById('delete-password').value = 'Owner-Pass-2';
    d.getElementById('delete-confirm-text').value = 'delete';
    fire(w, d.getElementById('delete-account-form'));
    await sleep(300);
    assert.match(alertText(d), /Type DELETE/);
    assert.ok(api.users.has('owner@school.edu'));
    d.getElementById('delete-confirm-text').value = 'DELETE';
    fire(w, d.getElementById('delete-account-form'));
    await sleep(500);
    assert.strictEqual(api.users.has('owner@school.edu'), false, 'the account is deleted');
    assert.strictEqual(d.getElementById('user-name-disp').textContent, 'Not signed in');
    assert.deepStrictEqual(w.__errors, [], 'no script errors: ' + w.__errors.join(' | '));
    w.close();
    console.log('✓ Web UI: change password re-checks the current one; deletion needs the password and the typed word.');
  }

  // ---------------------------------------------------------------- student logins: a teacher creates the ID, the student signs in
  {
    const classWithTwo = () => ({
      id: 'cls_g9', name: 'Grade 9 Maths', academicYear: '2026-2027', term: 'Fall Final',
      schoolName: 'Apex International Academy', principalName: 'Dr. Vance', teacherName: 'Ms. Rivera',
      gradingSystem: 'standard', passingPercentage: 40, enableWeights: false, reportCardTemplate: 'modern',
      students: [
        { id: 'std_ada', name: 'Ada Lovelace', rollNo: '1', className: 'General', subjects: [{ id: 1, name: 'Mathematics', obtained: 91, max: 100, credits: 1 }] },
        { id: 'std_alan', name: 'Alan Turing', rollNo: '2', className: 'General', subjects: [{ id: 1, name: 'Mathematics', obtained: 55, max: 100, credits: 1 }] }
      ]
    });
    const api = createFakeSupabase();
    const teacher = api.seedUser('ms.rivera@school.edu', 'Teacher-Pass-1', { full_name: 'Ms. Rivera' });
    api.workspaces.set(teacher.id, { classData: classWithTwo(), tasks: [] });
    const dom = await boot(api.fetch, null, { cloud: api });
    const w = dom.window;
    const d = w.document;
    const studentRowCount = () => api.studentLinks.length;
    const openRoster = async () => {
      d.querySelector('[data-target="roster-panel"]').click();
      await sleep(300);
    };

    // the sign-up form offers teachers and administrators only: students get their ID from a teacher
    assert.strictEqual(d.querySelector('#signup-role option[value="student"]'), null, 'no student sign-up');
    assert.ok(d.getElementById('auth-tab-student'), 'students have their own sign-in tab');

    await signInWith(w, 'ms.rivera@school.edu', 'Teacher-Pass-1');
    await openRoster();
    assert.ok(d.querySelector('.login-cell'), 'the roster has a login column');
    const create = d.querySelector('.login-create-btn[data-roster-id="std_ada"]');
    assert.ok(create, 'a student without a login can be given one');
    create.click();
    await sleep(400);
    assert.ok(d.getElementById('login-credentials-modal').classList.contains('active'), 'the new login is shown to the teacher');
    const loginId = d.getElementById('login-credentials-id').textContent;
    const password = d.getElementById('login-credentials-password').textContent;
    assert.match(loginId, /^APX-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/, 'the ID has the APX-XXXX-XXXX form');
    assert.strictEqual(password.length, 12, 'a temporary password is generated');
    assert.strictEqual(studentRowCount(), 1);
    d.getElementById('login-credentials-done').click();
    await sleep(50);
    assert.strictEqual(d.getElementById('login-credentials-password').textContent, '', 'the password leaves the screen when the dialog closes');
    assert.ok(d.querySelector('.login-cell').textContent.includes(loginId), 'the roster shows the ID');
    assert.ok(d.querySelector('.login-create-btn[data-roster-id="std_alan"]'), 'Alan still has no login');
    assert.ok(!JSON.stringify(api.studentLinks).includes(password), 'the password is not stored with the link');
    assert.ok(!JSON.stringify(api.workspaces.get(teacher.id)).includes(password), 'nor in the class');
    console.log('✓ Web UI: a teacher creates a student ID and temporary password; the password is shown once and never stored.');

    // ------------------------------------------------------------ the student signs in and sees only their own report
    d.getElementById('menu-sign-out').click();
    await sleep(300);
    d.getElementById('auth-tab-student').click();
    d.getElementById('student-login-id').value = `  ${loginId.toLowerCase()}  `;
    d.getElementById('student-password').value = 'Not-The-Password-1';
    fire(w, d.getElementById('student-signin-form'));
    await sleep(400);
    assert.match(alertText(d), /student ID or password is not right/, 'a wrong password is refused without saying which part is wrong');
    assert.ok(!d.body.classList.contains('student-mode'));

    const beforeStudent = api.requests.length;
    d.getElementById('student-password').value = password;
    fire(w, d.getElementById('student-signin-form'));
    await sleep(600);
    assert.ok(d.body.classList.contains('student-mode'), 'the student gets the report-only view');
    assert.ok(!d.getElementById('student-banner').hidden, 'the banner names the student');
    assert.match(d.getElementById('student-banner-id').textContent, new RegExp(loginId), 'and their ID');
    assert.match(d.getElementById('rc-disp-name').textContent, /Ada Lovelace/, 'the report is Ada’s');
    assert.ok(!d.body.textContent.includes('Alan Turing'), 'no other student appears anywhere');
    assert.ok(d.body.textContent.includes('Apex International Academy'), 'the class header (school, term) is shown');
    assert.strictEqual(api.requests.slice(beforeStudent).filter((r) => r.op === 'rest' && r.method === 'POST').length, 0, 'a student never saves a workspace');
    assert.strictEqual(d.getElementById('menu-delete-account').style.display, 'none', 'a student cannot delete the login from the menu');
    assert.deepStrictEqual(w.__errors, [], 'no script errors for the student: ' + w.__errors.join(' | '));
    console.log('✓ Web UI: a student signs in with the ID (any letter case) and sees only their own report, read-only; nothing is saved.');

    // a student's session ends cleanly
    d.getElementById('menu-sign-out').click();
    await sleep(300);
    assert.ok(!d.body.classList.contains('student-mode'), 'signing out leaves the student view');
    assert.ok(d.getElementById('auth-modal').classList.contains('active'), 'and returns to sign-in');

    // ------------------------------------------------------------ the teacher resets the password; the old one stops working
    await signInWith(w, 'ms.rivera@school.edu', 'Teacher-Pass-1');
    await openRoster();
    d.querySelector('.login-reset-btn[data-roster-id="std_ada"]').click();
    await sleep(400);
    const newPassword = d.getElementById('login-credentials-password').textContent;
    assert.notStrictEqual(newPassword, password, 'a reset gives a new password');
    assert.strictEqual(d.getElementById('login-credentials-id').textContent, loginId, 'and keeps the same ID');
    d.getElementById('login-credentials-done').click();
    d.getElementById('menu-sign-out').click();
    await sleep(300);
    d.getElementById('auth-tab-student').click();
    d.getElementById('student-login-id').value = loginId;
    d.getElementById('student-password').value = password;
    fire(w, d.getElementById('student-signin-form'));
    await sleep(400);
    assert.match(alertText(d), /student ID or password is not right/, 'the old password no longer works');
    d.getElementById('student-password').value = newPassword;
    fire(w, d.getElementById('student-signin-form'));
    await sleep(600);
    assert.ok(d.body.classList.contains('student-mode'), 'the new password works');
    d.getElementById('menu-sign-out').click();
    await sleep(300);
    console.log('✓ Web UI: a password reset by the teacher replaces the old password at once; the ID stays the same.');

    // ------------------------------------------------------------ the teacher removes a login; deleting a student removes theirs
    await signInWith(w, 'ms.rivera@school.edu', 'Teacher-Pass-1');
    await openRoster();
    d.querySelector('.login-remove-btn[data-roster-id="std_ada"]').click();
    await sleep(400);
    assert.strictEqual(studentRowCount(), 0, 'the login is removed');
    assert.ok(d.querySelector('.login-create-btn[data-roster-id="std_ada"]'), 'and the roster offers a new one');

    d.querySelector('.login-create-btn[data-roster-id="std_ada"]').click();
    await sleep(400);
    d.getElementById('login-credentials-done').click();
    assert.strictEqual(studentRowCount(), 1);
    d.querySelector('.delete-std-btn[data-index="0"]').click();
    await sleep(500);
    assert.strictEqual(studentRowCount(), 0, 'a student removed from the class takes their login with them');
    assert.strictEqual([...api.users.keys()].filter((e) => e.endsWith('@students.invalid')).length, 0, 'and their student account');
    console.log('✓ Web UI: removing a login, or a student from the class, removes the student account with it.');

    // ------------------------------------------------------------ deleting the teacher's account removes the student logins too
    d.querySelector('.login-create-btn[data-roster-id="std_alan"]').click();
    await sleep(400);
    d.getElementById('login-credentials-done').click();
    assert.strictEqual(studentRowCount(), 1);
    d.getElementById('menu-delete-account').click();
    d.getElementById('delete-password').value = 'Teacher-Pass-1';
    d.getElementById('delete-confirm-text').value = 'DELETE';
    fire(w, d.getElementById('delete-account-form'));
    await sleep(500);
    assert.strictEqual(api.users.has('ms.rivera@school.edu'), false, 'the teacher’s account is deleted');
    assert.strictEqual(studentRowCount(), 0, 'and the student logins that teacher created');
    assert.strictEqual([...api.users.keys()].filter((e) => e.endsWith('@students.invalid')).length, 0, 'and their student accounts');
    assert.deepStrictEqual(w.__errors, [], 'no script errors: ' + w.__errors.join(' | '));
    w.close();
    console.log('✓ Web UI: deleting a teacher account also deletes the student logins that teacher created.');
  }

  // ---------------------------------------------------------------- a CSV re-import keeps each student's login
  {
    const api = createFakeSupabase();
    const teacher = api.seedUser('ms.rivera@school.edu', 'Teacher-Pass-1', { full_name: 'Ms. Rivera' });
    api.workspaces.set(teacher.id, {
      classData: {
        id: 'cls_g9', name: 'Grade 9 Maths', academicYear: '2026-2027', term: 'Fall Final', schoolName: 'Apex International Academy',
        gradingSystem: 'standard', passingPercentage: 40, enableWeights: false, reportCardTemplate: 'modern',
        students: [
          { id: 'std_ada', name: 'Ada Lovelace', rollNo: '1', className: 'General', subjects: [{ id: 1, name: 'Mathematics', obtained: 91, max: 100, credits: 1 }] },
          { id: 'std_alan', name: 'Alan Turing', rollNo: '2', className: 'General', subjects: [{ id: 1, name: 'Mathematics', obtained: 55, max: 100, credits: 1 }] }
        ]
      },
      tasks: []
    });
    const dom = await boot(api.fetch, null, { cloud: api });
    const w = dom.window;
    const d = w.document;
    const alerts = [];
    w.alert = (message) => alerts.push(String(message));
    w.confirm = () => true;
    await signInWith(w, 'ms.rivera@school.edu', 'Teacher-Pass-1');
    d.querySelector('[data-target="roster-panel"]').click();
    await sleep(300);

    const credentials = {};
    for (const rosterId of ['std_ada', 'std_alan']) {
      d.querySelector(`.login-create-btn[data-roster-id="${rosterId}"]`).click();
      await sleep(400);
      credentials[rosterId] = {
        loginId: d.getElementById('login-credentials-id').textContent,
        password: d.getElementById('login-credentials-password').textContent
      };
      d.getElementById('login-credentials-done').click();
      await sleep(50);
    }
    assert.strictEqual(api.studentLinks.length, 2, 'both students have a login');

    // The teacher re-imports the marks from a spreadsheet: Ada (same roll number) is in it, Alan is not
    const csv = 'Student Name,Roll Number,Class,Mathematics\nAda Lovelace,1,General,95\n';
    const input = d.getElementById('csv-file-input');
    Object.defineProperty(input, 'files', { value: [new w.File([csv], 'roster.csv', { type: 'text/csv' })], configurable: true });
    input.dispatchEvent(new w.Event('change'));
    await sleep(500);
    assert.deepStrictEqual(alerts, [], 'the import is accepted: ' + alerts.join(' | '));
    const linkedRosterIds = api.studentLinks.map((x) => x.rosterId);
    assert.deepStrictEqual(linkedRosterIds, ['std_ada'], 'Ada keeps her ID; Alan left the roster, so his login was removed');
    assert.ok(d.querySelector('.login-cell').textContent.includes(credentials.std_ada.loginId), 'the roster still shows Ada’s ID');
    assert.strictEqual([...api.users.keys()].filter((e) => e.endsWith('@students.invalid')).length, 1, 'and only her student account is left');
    console.log('✓ Web UI: re-importing a roster keeps the logins of students still in it and removes the logins of students who left.');

    // Ada's login still opens her report card after the re-import
    d.getElementById('menu-sign-out').click();
    await sleep(300);
    d.getElementById('auth-tab-student').click();
    d.getElementById('student-login-id').value = credentials.std_ada.loginId;
    d.getElementById('student-password').value = credentials.std_ada.password;
    fire(w, d.getElementById('student-signin-form'));
    await sleep(600);
    assert.ok(d.body.classList.contains('student-mode'), 'Ada signs in to her report card');
    assert.match(d.getElementById('rc-disp-name').textContent, /Ada Lovelace/, 'and sees her own record');
    assert.deepStrictEqual(w.__errors, [], 'no script errors: ' + w.__errors.join(' | '));
    w.close();
    console.log('✓ Web UI: a student whose roll number is still in the imported class signs in after the re-import.');
  }

  // ---------------------------------------------------------------- a student reopens the app, changes the password, signs out
  {
    const api = createFakeSupabase();
    const teacher = api.seedUser('ms.rivera@school.edu', 'Teacher-Pass-1', { full_name: 'Ms. Rivera' });
    api.workspaces.set(teacher.id, {
      classData: {
        id: 'cls_g9', name: 'Grade 9 Maths', academicYear: '2026-2027', term: 'Fall Final', schoolName: 'Apex International Academy',
        gradingSystem: 'standard', passingPercentage: 40, enableWeights: false, reportCardTemplate: 'modern',
        students: [{ id: 'std_ada', name: 'Ada Lovelace', rollNo: '1', className: 'General', subjects: [{ id: 1, name: 'Mathematics', obtained: 91, max: 100, credits: 1 }] }]
      },
      tasks: []
    });
    const first = await boot(api.fetch, null, { cloud: api });
    const w = first.window;
    const d = w.document;
    w.alert = () => {};
    w.confirm = () => true;
    await signInWith(w, 'ms.rivera@school.edu', 'Teacher-Pass-1');
    d.querySelector('[data-target="roster-panel"]').click();
    await sleep(300);
    d.querySelector('.login-create-btn[data-roster-id="std_ada"]').click();
    await sleep(400);
    const loginId = d.getElementById('login-credentials-id').textContent;
    const password = d.getElementById('login-credentials-password').textContent;
    d.getElementById('login-credentials-done').click();
    await sleep(50);
    d.getElementById('menu-sign-out').click();
    await sleep(300);
    d.getElementById('auth-tab-student').click();
    d.getElementById('student-login-id').value = loginId;
    d.getElementById('student-password').value = password;
    fire(w, d.getElementById('student-signin-form'));
    await sleep(600);
    assert.ok(d.body.classList.contains('student-mode'), 'Ada signs in');
    w.close();

    // Reopening the app (the session is still remembered) goes straight to the report card, not to the teacher's gradebook
    const reopened = await boot(api.fetch, null, { cloud: api });
    const r = reopened.window;
    const rd = r.document;
    await sleep(400);
    assert.ok(rd.body.classList.contains('student-mode'), 'a reopened app shows the student their report card');
    assert.match(rd.getElementById('rc-disp-name').textContent, /Ada Lovelace/, 'and it is Ada’s');
    assert.ok(!rd.getElementById('student-banner').hidden, 'with the banner');

    // The banner changes the password (the old one stops working) and signs out
    const newPassword = 'Ada-New-Pass-2';
    rd.getElementById('student-banner-password').click();
    await sleep(200);
    rd.getElementById('change-current-password').value = password;
    rd.getElementById('change-new-password').value = newPassword;
    rd.getElementById('change-confirm-password').value = newPassword;
    fire(r, rd.getElementById('change-password-form'));
    await sleep(500);
    assert.ok(!rd.getElementById('auth-modal').classList.contains('active'), 'the password change is accepted');
    rd.getElementById('student-banner-signout').click();
    await sleep(300);
    assert.ok(!rd.body.classList.contains('student-mode'), 'the banner signs the student out');

    rd.getElementById('auth-tab-student').click();
    rd.getElementById('student-login-id').value = loginId;
    rd.getElementById('student-password').value = password;
    fire(r, rd.getElementById('student-signin-form'));
    await sleep(400);
    assert.match(alertText(rd), /student ID or password is not right/, 'the old password no longer works');
    rd.getElementById('student-password').value = newPassword;
    fire(r, rd.getElementById('student-signin-form'));
    await sleep(500);
    assert.ok(rd.body.classList.contains('student-mode'), 'the new password opens the report card');
    assert.deepStrictEqual(r.__errors, [], 'no script errors: ' + r.__errors.join(' | '));
    r.close();
    console.log('✓ Web UI: a student reopens the app straight to their report card, changes the password from the banner, and signs out.');
  }

  // ---------------------------------------------------------------- printing: a tall official card is fitted to one page
  {
    const api = createFakeSupabase();
    const teacher = api.seedUser('print.teacher@school.edu', 'Print-Pass-1', { full_name: 'Print Teacher' });
    const subjects = (names) => names.map((name, i) => ({ id: i + 1, name, obtained: 70 + i, max: 100, credits: 1 }));
    api.workspaces.set(teacher.id, {
      classData: {
        id: 'cls_print', name: 'Grade 10', academicYear: '2026-2027', term: 'Final', schoolName: 'Apex International Academy',
        principalName: 'Dr. Vance', teacherName: 'Ms. Rivera', gradingSystem: 'standard', passingPercentage: 40,
        enableWeights: false, reportCardTemplate: 'ivy',
        students: [
          { id: 'std_long', name: 'Long Record', rollNo: '1', className: 'General', subjects: subjects(['Maths', 'Physics', 'History', 'Art', 'Chemistry', 'Biology', 'English', 'Music', 'Economics', 'Geography']) },
          { id: 'std_short', name: 'Short Record', rollNo: '2', className: 'General', subjects: subjects(['Maths', 'English']) },
        ],
      },
      tasks: [],
    });
    const dom = await boot(api.fetch, (w) => {
      // jsdom does no layout: a card reports the height it would have on screen, set by the test
      w.__cardHeight = 1420;
      Object.defineProperty(w.HTMLElement.prototype, 'offsetHeight', {
        configurable: true,
        get() { return this.classList.contains('report-card-wrapper') ? w.__cardHeight : 0; },
      });
    }, { cloud: api });
    const w = dom.window;
    const d = w.document;
    await signInWith(w, 'print.teacher@school.edu', 'Print-Pass-1');
    d.getElementById('generate-report-btn').click();
    await sleep(200);
    const card = d.getElementById('printable-report-card');
    assert.ok(visible(d.getElementById('report-card-panel')), 'the official card is shown');

    const scaleOf = (el) => el.style.zoom;
    w.dispatchEvent(new w.Event('beforeprint'));
    const fitted = scaleOf(card);
    assert.ok(Math.abs(parseFloat(fitted) - 1040 / 1420) < 0.001, 'a card taller than a page is shrunk to fit it: ' + fitted);
    w.dispatchEvent(new w.Event('afterprint'));
    assert.strictEqual(scaleOf(card), '', 'the shrinking is undone after printing');

    w.__cardHeight = 900;
    w.dispatchEvent(new w.Event('beforeprint'));
    assert.strictEqual(scaleOf(card), '', 'a card that already fits a page is printed at full size');
    w.dispatchEvent(new w.Event('afterprint'));

    // the batch print fits every card to its own page
    w.__cardHeight = 1420;
    d.getElementById('batch-print-btn').click();
    await sleep(200);
    const batchCards = d.querySelectorAll('#batch-print-container .batch-card');
    assert.strictEqual(batchCards.length, 2, 'both graded students have a card in the batch');
    assert.ok(Math.abs(parseFloat(batchCards[0].style.zoom) - 1040 / 1420) < 0.001, 'each batch card is fitted to a page');
    assert.strictEqual(d.getElementById('batch-print-container').style.display, '', 'the batch container is hidden again on screen');
    assert.deepStrictEqual(w.__errors, [], 'no script errors: ' + w.__errors.join(' | '));
    w.close();
    console.log('✓ Web UI: a tall official card (and each batch card) is shrunk to fit one printed page; it is restored afterwards.');
  }

  console.log('\nWeb UI checks passed.');
})().catch((error) => {
  console.error('Web UI test FAILED:', error);
  process.exit(1);
});
