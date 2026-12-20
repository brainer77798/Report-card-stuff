# GradePilot

GradePilot is a multi-school academic management application. It covers gradebooks with weighted categories, assignments with attachments, a timezone-aware planner, attendance registers, analytics, exportable reports, notifications and an audit trail. It runs on Next.js (App Router) with Supabase for Postgres, Auth and Storage. Each school's data is isolated by row-level security policies in the database.

> **Status:** the code, database schema and automated tests are in place and pass locally. The app has **not** been run against a live Supabase project, has not sent a real email through Resend, and has not been deployed. The Streamlit dashboard passes its tests locally but has not been connected to a live project. [BUILD_STATUS.md](BUILD_STATUS.md) lists exactly what was run and what was not.

## What it does

| Role           | Main capabilities                                                                                                                                                                                                                         |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Platform admin | Create schools, view the platform overview, add school admins, read the audit log                                                                                                                                                         |
| School admin   | School settings, academic years and terms, subjects, classes, students, staff invitations, class-subject assignments, gradebook settings, attendance, reports                                                                             |
| Teacher        | Gradebooks for their own class subjects (autosave grid, weighted categories, publish work and term grades, corrections with a reason, history, comments), assignments with attachments, attendance registers, planner, analytics, reports |
| Student        | Published grades and comments, assignments with attachments and progress, own attendance history, planner, own report card, notifications, data export                                                                                    |

Shared across roles: six-digit email codes for sign-up and password reset, secure email change, notifications with per-type preferences, and an audit trail written by database triggers.

## Stack

Next.js 16.5 (App Router, `src/proxy.ts`), React 19, TypeScript (strict), Tailwind CSS 4, Supabase (Auth, Postgres, Storage), Zod 4, React Hook Form, Recharts, FullCalendar 6, exceljs, jsPDF, Vitest, Playwright (configured, no specs yet), ESLint, Prettier. The Streamlit dashboard uses Python, Streamlit 1.50 and supabase-py 2.33, tested with pytest.

## Quick start

Requires Node.js 20.9 or newer.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. Until `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` are set in `.env.local`, every page shows a configuration message. Signing in also needs a Supabase project (see below).

## Streamlit dashboard

`streamlit_app.py` is an analytics dashboard that reads the same Supabase data as the web app. It is a separate Python project, and the web app does not depend on it. Details and deployment steps are in [docs/deployment.md](docs/deployment.md#streamlit-dashboard).

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
cp .streamlit/secrets.toml.example .streamlit/secrets.toml   # then add the real values
.venv/bin/streamlit run streamlit_app.py
```

Use only the publishable key in the dashboard's settings. It refuses a secret key.

## Database

Local Supabase needs Docker and the Supabase CLI. Neither was available where this was built, so these commands have **not** been run here:

```bash
npm run db:start     # start the local Supabase stack
npm run db:reset     # apply supabase/migrations/*, then supabase/seed.sql (fake development data)
npm run db:types     # regenerate src/types/database.generated.ts from the local database
```

Without Docker, `npm run db:check` applies every migration to an in-memory Postgres (PGlite) and reports the table count. `npm run db:types:offline` regenerates the types the same way.

Never run `supabase/seed.sql` against a production project.

## Environment variables

| Variable                               | Used by            | Notes                                                                                                                                                                                       |
| -------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | Browser and server | Required. Project URL. It is also written into the Content-Security-Policy at build time.                                                                                                   |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser and server | Required. The publishable key is designed for the browser.                                                                                                                                  |
| `NEXT_PUBLIC_SITE_URL`                 | Server             | Public origin used in email links and redirects. Defaults to `http://localhost:3000`.                                                                                                       |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY`       | Browser            | Optional. Shows the Cloudflare Turnstile widget. The token is forwarded to Supabase Auth, which verifies it.                                                                                |
| `SUPABASE_SECRET_KEY`                  | Server only        | Privileged key. Used by the shared rate limiter and the reminder cron. Without it, rate limiting falls back to a per-process, best-effort memory limiter. Never prefix with `NEXT_PUBLIC_`. |
| `CRON_SECRET`                          | Server only        | At least 32 characters. Bearer token for `GET /api/cron/reminders`. The route returns 503 until it is set to a valid value.                                                                 |

The Streamlit dashboard reads the same two `NEXT_PUBLIC_` values from `.streamlit/secrets.toml` or the environment. It never reads `SUPABASE_SECRET_KEY`.

## Commands

```bash
npm run dev            # development server
npm run build          # production build
npm run start          # serve the production build
npm run typecheck      # tsc --noEmit
npm run lint           # ESLint
npm run format:check   # Prettier, check only
npm run format         # Prettier, write
npm run test:unit      # Vitest unit tests
npm run test:db        # database, RLS and workflow tests against in-memory Postgres
npm run test:e2e       # Playwright (no specs exist yet)
npm run db:check       # apply migrations to in-memory Postgres
npm run check          # typecheck, lint and all Vitest suites
.venv/bin/python -m pytest              # Streamlit dashboard tests (after pip install -r requirements-dev.txt)
.venv/bin/streamlit run streamlit_app.py  # Streamlit dashboard
```

## Project layout

```
src/app/            routes (App Router): (auth), (onboarding), (app) modules, api/ route handlers
src/features/       feature modules: server actions, data loaders and client components per area
src/lib/            auth and session, permissions, Zod validations, calculations, exports, Supabase clients
src/components/     shared UI kit, form helpers, charts, layout
src/types/          generated database types
supabase/           migrations, development seed, config.toml, email templates
tests/unit/         pure logic: grading, dates, validation, exports, term computation
tests/integration/  migrations applied to PGlite; RLS, workflow and seed tests
scripts/            type generation and migration tools
streamlit_app.py    Streamlit analytics dashboard (entry point)
gradepilot_dashboard/  dashboard settings, data access and table shaping
tests/python/       dashboard tests (pytest)
docs/               architecture, database, authentication, email setup, deployment, security, testing
```

## Documentation

- [BUILD_STATUS.md](BUILD_STATUS.md): what is complete, what is not, known issues, test results, and owner actions
- [docs/architecture.md](docs/architecture.md)
- [docs/database.md](docs/database.md)
- [docs/authentication.md](docs/authentication.md)
- [docs/email-setup.md](docs/email-setup.md): Resend, Supabase SMTP, DNS, email templates
- [docs/deployment.md](docs/deployment.md)
- [docs/security.md](docs/security.md)
- [docs/testing.md](docs/testing.md)

## Known limitations

- Not verified against live Supabase Auth, real email delivery, or Storage.
- No account deletion and no avatar upload in the interface.
- Email change needs Supabase's "Secure email change" setting enabled.
- The Streamlit dashboard has not been run against a live Supabase project or deployed to Streamlit Community Cloud.

The full list is in [BUILD_STATUS.md](BUILD_STATUS.md).
