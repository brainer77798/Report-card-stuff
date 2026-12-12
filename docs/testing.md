# Testing

GradePilot has three automated suites that run without network access: two for the Next.js app and one for the Streamlit dashboard. It also has a configured but empty end-to-end setup. Results from the last run are in [BUILD_STATUS.md](../BUILD_STATUS.md).

## Commands

```bash
npm run test:unit      # tests/unit: Vitest, pure logic
npm run test:db        # tests/integration: Vitest against in-memory Postgres (PGlite)
npm run test           # both suites
npm run typecheck      # TypeScript, strict
npm run lint           # ESLint
npm run format:check   # Prettier
npm run build          # production build (type checks and compiles every route)
npm run db:check       # applies every migration and reports the table count
npm run test:e2e       # Playwright; no specs exist yet
.venv/bin/python -m pytest   # Streamlit dashboard tests (tests/python); run inside .venv
```

## Unit tests (`tests/unit`)

| File                         | Covers                                                                                                                                                                                                                                                                                                                     |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `grading.test.ts`            | Weighted categories (exact averages, renormalising when a category has no graded work, excused and missing work, extra credit, zero-maximum items), weight validation, total-points and average-percent methods, drop-lowest, letter scales, rounding modes, mean and median, and the recalculation diff used for previews |
| `term-grades.test.ts`        | `computeTermGrades` on worked examples: weighted totals, total-points versus average-percent, ungraded, excused and missing work, and categories with no graded work. The gradebook preview and publishing both use this function                                                                                          |
| `attendance-dates.test.ts`   | Attendance rates (late counts as attended, excused days removed, no division by zero), IANA zone validation, wall-clock to UTC conversion across daylight saving changes, offsets, overdue and term-containment helpers                                                                                                    |
| `validation-auth.test.ts`    | Sign-up and auth schemas (six-digit codes, password strength and rules, reset and change rules, email change), the safe-redirect check, the role permission matrix and navigation, and database error messages                                                                                                             |
| `exports-and-format.test.ts` | CSV escaping and formula neutralisation, CSV parse round-trip, XLSX and PDF output, byte formatting, safe storage file names                                                                                                                                                                                               |

Total in the last run: **87 tests, all passed** across six files. The newest file, `proxy-paths.test.ts`, checks which paths are reachable without a session.

Server-only modules are imported in tests through an alias to `tests/stubs/server-only.ts`, which lets them load outside Next.js.

## Database tests (`tests/integration`)

The helpers apply every migration to an in-memory Postgres (PGlite, a WebAssembly build of Postgres) and provide an `auth` and `storage` schema stub, so policies can be exercised with different user identities.

| File                   | Covers                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rls-security.test.ts` | 37 tests in eight groups: identity and privilege escalation (self-promotion through memberships, unverified and suspended users, the last school administrator), school isolation, student record privacy, teacher scoping, platform administrator scope, invitations, private functions (the rate limiter and dispatch are service-role only), audit log visibility, and storage policies (private buckets, size and type limits, attachment and report file access) |
| `workflows.test.ts`    | 32 tests: category setup and weight rules, score limits, grade history, publication and configuration snapshots, locked published grades and documented corrections, unpublishing, term publication by non-managers, student progress, notification preferences, announcements, reminder dispatch, planner visibility and validation, teacher and student aggregates, weekly attendance trends, and school and year limits                                            |
| `seed.test.ts`         | 2 tests: the development seed runs on the migrated schema and builds a coherent demo school; it refuses to run when real (non-test) users exist                                                                                                                                                                                                                                                                                                                       |

Total in the last run: **71 tests, all passed**.

These tests do not use the Supabase API, GoTrue, real JWTs, or Storage. They show that the SQL policies and functions behave as written. They do not show that the live project is configured the same way.

## Streamlit dashboard tests (`tests/python`)

Install the dev requirements into `.venv` first (see [docs/deployment.md](deployment.md#streamlit-dashboard)). The tests use fake data and make no network calls.

| File              | Covers                                                                                                                                                          |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test_config.py`  | Missing settings; refusal of secret keys (`sb_secret_…` and `service_role` JWTs); refusal of plain `http://` for remote hosts; `http://localhost` allowed       |
| `test_shaping.py` | Membership grouping, averages and distributions, attendance rate (excused days excluded, late counted as present), assignment and grade tables, the week window |
| `test_data.py`    | Sign-in rules (unconfirmed accounts refused, one generic error message), and that each query passes the school and class filters                                |
| `test_app.py`     | Runs the Streamlit script with Streamlit's test harness: the configuration message, the sign-in form, and the staff and student views with fake rows            |

Total in the last run: **37 tests, all passed**.

## Coverage gaps

- **No end-to-end browser tests.** `playwright.config.ts` is set up for desktop and mobile projects and starts the dev server, but `tests/e2e` does not exist. `npm run test:e2e` reports "No tests found". Browser binaries are not installed.
- **No component tests.** React Testing Library is not used.
- **No live Supabase tests.** Sign-up codes, recovery, email change, storage signed URLs and the cron route against a real project are untested. The dashboard's sign-in and queries against a real project are untested too.
- **No email delivery tests.** Resend and DNS are configured outside the repository.
- **No accessibility audit.** The forms use labels and `aria-*` attributes, but no automated accessibility check has been run.
- **No load or performance tests.**

## Manual checks performed

- Production build served locally. Protected pages redirect to `/login`; API routes return JSON `401`; the cron route returns `503` without `CRON_SECRET`.
- Development server: `/login` rendered the sign-in form in the built-in browser.

## Adding tests

- Pure logic goes in `tests/unit`. Import from `@/` paths.
- Anything that touches the database goes in `tests/integration`, using the helpers in `tests/integration/helpers`. Add an RLS test for every new table, policy or grant.
- Keep tests deterministic: fix dates and timezones explicitly.
