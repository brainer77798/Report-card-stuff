# GradePilot — build status

Last updated: 2026-12-12. This file records what was built, what was run, what passed, and what was not verified. Nothing here claims a live integration works unless the Verification section says it was run.

## Summary

- The application, database schema, authorization rules and unit/database test suites are implemented in this project.
- Type checking, linting, formatting, unit tests, database tests and the production build all pass.
- Not verified: anything that needs a live Supabase project, real email delivery through Resend, a browser session against a real account, or a deployed environment.
- A Streamlit analytics dashboard (`streamlit_app.py`) reads the same Supabase data. Its 37 Python tests pass, and it was served and rendered locally with placeholder settings. It has not been connected to a live project or deployed.
- Nothing has been deployed. The project is a git repository on `main`. The first commit (`334e349`) is pushed to `brainer77798/Report-card-stuff`. Later commits are local only.

## Completed

**Foundation**

- Next.js 16.5 App Router application, React 19, strict TypeScript, Tailwind CSS 4, shadcn-style UI kit.
- Security headers from `next.config.ts`: Content-Security-Policy, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, Referrer-Policy, Permissions-Policy, HSTS.
- ESLint, Prettier, Vitest configuration.

**Database (`supabase/migrations`, 9 files)**

- 30 public tables with row-level security, column-level grants on sensitive writes, and the RPCs and triggers listed in [docs/database.md](docs/database.md).
- Storage buckets for avatars, assignment attachments (private) and report exports (private).
- Development-only seed at `supabase/seed.sql`.
- Generated types in `src/types/database.generated.ts`.

**Authentication and accounts** (see [docs/authentication.md](docs/authentication.md))

- Sign-up with a six-digit email code (`verifyOtp`), resend with a 60-second cooldown.
- Sign-in with password. Accounts whose email is not confirmed are sent to `/auth/unverified` and cannot reach protected data.
- Password recovery by six-digit code, gated by an httpOnly cookie.
- Password change with re-authentication.
- Secure email change requiring confirmation at both the old and new address.
- Per-IP and per-email rate limits on sign-in, sign-up, verification and recovery, backed by the database when `SUPABASE_SECRET_KEY` is set.
- Optional Turnstile CAPTCHA, forwarded to Supabase Auth.
- Sign-up and password reset return the same response whether or not the account exists.

**Schools and academic structure**

- Create schools (platform admin), school settings, academic years and terms, subjects, classes, students, staff invitations (with invite codes), class-subject assignments.

**Gradebook** (`/gradebook`)

- Weighted categories that must total 100, with optional drop-lowest.
- Two calculation methods: total points and average percent. Rounding modes and precision are configurable.
- Grid with per-cell autosave, late flags, extra-credit limits, and comments.
- Publish and unpublish assignment results. Students see results only after publication.
- Term grades are computed on the server at publish time. Published grades are not recalculated silently; a recalculation preview shows the difference from the last publication.
- Published grades can only change through `correct_grade`, which requires a reason and writes history.

**Assignments** (`/assignments`)

- Create and edit assignments with due date and time in the school's timezone, status (draft, published, archived), category and term.
- Attachments (PDF, images, text, CSV, Office files; 10 MB each) stored in the private bucket and served through 300-second signed URLs.
- Students see only published assignments in their class, with their own progress.

**Attendance** (`/attendance`)

- Class register by date with present, absent, late and excused states, notes, "mark all present", and an unsaved-changes indicator.
- Students see their own last 60 days.

**Planner** (`/planner`)

- FullCalendar month, week and day views. Events have visibility private, class or school, and category.
- Reminders are written at creation time and dispatched by the database function `dispatch_due_reminders`, which runs from `GET /api/cron/reminders`.

**Analytics** (`/analytics`)

- Staff: subject averages, grade distribution, weekly attendance trend, assignment statistics, with class, subject and term filters.
- Students: their own published term grades.

**Reports** (`/reports`)

- Six kinds: report card, grade report, class report, attendance report, subject report, term summary.
- CSV, XLSX and PDF output. Formula-injection protection in CSV and XLSX.
- Students can request reports only for themselves.
- Each generation is logged in `report_exports`.

**Notifications** (`/notifications`), **Settings** (`/settings`), **Audit log** (`/audit`)

- Notification list with unread filter, mark read, delete, and per-type preferences.
- Settings: profile, notification preferences, password, email change, JSON data export (`/api/account/export`).
- Audit log: read-only, for platform and school admins, populated by database triggers.

**Streamlit analytics dashboard** (`streamlit_app.py`, `gradepilot_dashboard/`; see [docs/deployment.md](docs/deployment.md#streamlit-dashboard))

- Sign-in with the web app's account. Accounts whose email is not confirmed are refused.
- Staff (school admins and teachers): subject averages, grade distribution, weekly attendance for one class, and assignment statistics, from the four `analytics_*` database functions.
- Students: their own published term grades.
- Every query runs as the signed-in user, so row-level security applies. The app refuses a secret key at startup and performs no writes.

## In progress or partially complete

- **Reports** are generated on request and returned to the browser. They are not stored in the `reports` bucket, so the `report_exports` row has no storage path and the file must be generated again to download.
- **Class report and attendance report** produce the same content with different titles.
- **Data export** covers the user's own records only. It does not include attachments.

## Not built

- Account deletion. The settings page says so.
- Avatar upload in the interface. The bucket exists.
- Playwright end-to-end specs. `playwright.config.ts` exists; `tests/e2e` does not.
- React component tests (Testing Library). Only unit and database tests were written.
- Server-side CAPTCHA verification in the app. Verification is performed by Supabase when Supabase CAPTCHA protection is enabled.
- A nonce-based Content-Security-Policy. The current policy allows inline scripts.

## Verification

Run on 2026-12-12 in the project folder.

| Check                            | Command                                         | Result                                                          |
| -------------------------------- | ----------------------------------------------- | --------------------------------------------------------------- |
| Type check                       | `npm run typecheck`                             | Passed                                                          |
| Lint                             | `npm run lint`                                  | Passed: 0 errors, 0 warnings                                    |
| Format                           | `npm run format:check`                          | Passed                                                          |
| Unit tests                       | `npm run test:unit`                             | **87 passed**, 0 failed (6 files)                               |
| Database, RLS and workflow tests | `npm run test:db`                               | **71 passed**, 0 failed (3 files: RLS 37, workflows 32, seed 2) |
| Migrations                       | `npm run db:check`                              | All migrations applied to in-memory Postgres; 30 public tables  |
| Production build                 | `npm run build`                                 | Passed; 36 routes                                               |
| Production server smoke test     | `npm run start` with `curl`                     | See below                                                       |
| Browser check                    | Built-in browser against the development server | `/login` rendered the sign-in form                              |
| End-to-end                       | `npm run test:e2e`                              | No specs exist: Playwright reports "No tests found"             |

**Streamlit dashboard** (`streamlit_app.py`), run on 2026-12-12:

- `.venv/bin/python -m pytest`: **37 passed**, 0 failed, across four files (`test_config.py`, `test_shaping.py`, `test_data.py`, `test_app.py`).
- `streamlit run streamlit_app.py --server.headless true`: `/_stcore/health` returned `ok`. Without settings, the page showed the configuration message. With placeholder settings, it showed the sign-in form in the built-in browser.
- After `.venv/` was added to the ignore lists: `npx tsc --noEmit`, `npx eslint .` and `npx prettier --check .` all passed.

**Production server smoke test** (without a session):

- 14 protected pages (for example `/dashboard`, `/gradebook`, `/assignments`, `/grades`, `/reports`, `/audit`) respond `307` to `/login`.
- `/login`, `/privacy` and `/terms` respond `200`.
- `POST /api/reports` and `GET /api/account/export` respond `401` with a JSON body. Before the fix in `src/lib/supabase/proxy.ts`, they redirected to `/login`, which a browser `fetch` would have followed and returned as the file.
- `GET /api/cron/reminders` responds `503` when `CRON_SECRET` is not set.

**Failures found and fixed during development**

- A permission-matrix unit test expected the old platform-admin navigation; it now includes the audit log.
- Attendance and grading controls used Tailwind colour tokens that were not defined (`success-foreground`, `warning-foreground`). They are now defined in `src/app/globals.css`.
- Several TypeScript and ESLint issues in new modules were fixed (duplicate `id` props, DB string types narrowed at runtime, stray imports, hydration-unsafe timezone lists).
- The `img` lint directive in `src/components/ui/misc.tsx` was on the wrong line; it is now correct.

**Not verified** (requires owner-provided services or an environment not available here)

- Supabase Auth in a live project: code delivery, the six-digit OTP flows, the `{{ .Token }}` email templates, resend cooldown behaviour, and the secure email-change double confirmation.
- Resend delivery, SPF/DKIM/DMARC alignment, and inbox placement.
- Row-level security and storage policies against the real Supabase API roles. The database tests run on PGlite with stubbed `auth` and `storage` schemas.
- Signed-URL upload and download for attachments and report files in a real bucket.
- The reminder cron, invoked by a real scheduler.
- Layouts on real phones, and the full set of browser workflows.
- Streamlit dashboard sign-in and queries against a live Supabase project, including whether row-level security returns the expected rows to each role. The dashboard was run only against fake data.
- A Streamlit Community Cloud deployment.

## Known issues and limitations

1. Live integrations are unverified (see above).
2. Email change depends on Supabase's "Secure email change" setting. If it is off, the second confirmation code is not sent.
3. The rate limiter uses memory per process when `SUPABASE_SECRET_KEY` is not set. That is not shared across instances, so it is best-effort only.
4. The CAPTCHA token is checked by Supabase, not by this application. It has no effect unless Supabase CAPTCHA protection is enabled.
5. The Content-Security-Policy allows `'unsafe-inline'` scripts, which this Next.js setup needs for hydration. `'unsafe-eval'` is allowed only in development.
6. Reminders that have already fired are not listed as scheduled.
7. The build prints a warning that it ignored a `package-lock.json` in a parent folder of the project. It does not affect the build. Setting `turbopack.root` in `next.config.ts` would silence it.
8. The audit log is append-only from the application's point of view, but it is not tamper-evident.
9. This project makes no FERPA, GDPR or other legal-compliance claims. A legal review is needed before handling real student data.
10. Streamlit Community Cloud runs Python 3.14. The first deploy failed because altair 5.5.0 does not import on Python 3.14. The pins are now Streamlit 1.52.2 and Altair 6.4.0. The fix has been checked against package metadata only, and the test suite has not yet been run on Python 3.14.

## Required credentials and owner actions

Nothing below has been done, because each step needs an account or a decision only the owner can make.

**Supabase**

1. Create a production project. Do not run `supabase/seed.sql` against it.
2. Apply the migrations (see [docs/deployment.md](docs/deployment.md)).
3. Configure Authentication as listed in [docs/email-setup.md](docs/email-setup.md): Site URL, redirect URLs, Confirm email, OTP length 6, OTP expiry 900 seconds, Secure email change, password policy, email templates, custom SMTP.
4. Optional: enable CAPTCHA protection with Turnstile.
5. Grant the first platform admin by setting `profiles.is_platform_admin = true` for that user, after they have signed up. Do this in the SQL editor as the project owner.

**Resend**

1. Create an account and verify a sending domain.
2. Add the SPF, DKIM and DMARC records Resend provides at the DNS host. Copy the values from Resend; do not guess them.
3. Create an API key and store it only in the Supabase SMTP settings and in the owner's password manager. It must not be placed in this repository or in application environment files.

**Hosting**

1. Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SITE_URL`, `SUPABASE_SECRET_KEY` and `CRON_SECRET` (generate it with a random generator; at least 32 characters).
2. Optional: `NEXT_PUBLIC_TURNSTILE_SITE_KEY`.
3. Schedule `GET <site origin>/api/cron/reminders` with header `Authorization: Bearer <CRON_SECRET>`. The repository does not include scheduler configuration.

**Streamlit Community Cloud** (only if the dashboard is hosted there)

1. Make sure the latest commit is on GitHub. A private repository needs the Streamlit GitHub app to be authorized for it.
2. Create an app from the repository with main file path `streamlit_app.py`. The root `requirements.txt` is installed automatically.
3. Choose Python 3.14 in the app's advanced settings, then paste the two settings from `.streamlit/secrets.toml.example` into the app's Secrets box, with real values. Use the publishable key only.
4. Set the app's sharing so that only the intended people can open it. The dashboard shows school data after sign-in.

**Decisions**

- Authorize deployment. Nothing has been deployed.
- Commission a legal review before real student data is stored.
- Decide whether to ship with the current CSP (inline scripts allowed) or invest in a nonce-based policy.
- Decide whether reports should be stored in the `reports` bucket for re-download.

## Tests executed, passed, failed

- Executed: 87 unit tests and 71 database tests, 37 Python dashboard tests, plus the checks listed in Verification.
- Passed: all of them in the final run.
- Failed in the final run: none.
- Not executed: end-to-end browser tests (none written), component tests (none written), any test against a live Supabase project or Resend.
