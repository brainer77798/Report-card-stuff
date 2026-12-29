# Deployment

Nothing has been deployed. Deployment needs the owner's authorization, a Supabase production project, and a Resend sending domain. The hosting steps below were checked locally against a production build, but no hosting platform has been used.

## Where to host this

GradePilot is a Next.js application. It runs on any host that can run a Node.js process: Render, Railway, Fly.io, a VPS, or Vercel. It cannot run on Streamlit Community Cloud or any other Streamlit runtime, because those run only Python Streamlit apps. See [Streamlit dashboard](#streamlit-dashboard) below.

## Requirements

- Node.js 20.9 or newer (`engines` in `package.json`).
- A Supabase project for production.
- A host that runs a long-lived Node process (`npm run start`). Serverless-only hosts work, but the rate limiter and cron route need the secret key, as described below.

## 1. Create the Supabase project (owner)

Create a production project in the Supabase dashboard. Keep the project URL, the publishable key and the secret key in the owner's password manager.

Do not run `supabase/seed.sql` against this project. It contains fake development data.

## 2. Apply the migrations

With the Supabase CLI installed and logged in:

```bash
npx supabase link --project-ref <your-project-ref>
npx supabase db push --remote --dry-run
npx supabase db push --remote
```

Read the dry run's list before the real push. `--remote` targets the linked hosted project; without it the CLI looks for a local database. `db push` applies the migrations in `supabase/migrations` in order. It does not run the seed. Take a backup first if the project already holds data.

Migrations are forward-only. To undo a change, write a new migration that reverses it.

## 3. Configure Supabase Auth and email

Follow [email-setup.md](email-setup.md): SMTP through Resend, Site URL and redirect URLs, Confirm email, OTP length and expiry, Secure email change, password policy, and the three email templates.

## 4. Set the first platform admin (owner)

Sign up with the owner's account first, so that a `profiles` row exists. Then, in the Supabase SQL editor:

```sql
update public.profiles
set is_platform_admin = true
where id = (select id from auth.users where email = 'owner@example.org');
```

Replace the address. This is the only way to create a platform admin; the application does not offer it.

## 5. Set environment variables on the host

| Variable                               | Value                                                                                   |
| -------------------------------------- | --------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | Production project URL. Needed at build time.                                           |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Production publishable key. Needed at build time.                                       |
| `NEXT_PUBLIC_SITE_URL`                 | Public origin, for example `https://gradepilot.yourdomain.example`                      |
| `SUPABASE_SECRET_KEY`                  | Production secret key (server only). Needed for shared rate limiting.                   |
| `CRON_SECRET`                          | A random value of at least 32 characters (server only)                                  |
| `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY`   | Required when more than one instance runs. The same value on every instance. See below. |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY`       | Optional. Turnstile site key. Needed at build time.                                     |

`NEXT_PUBLIC_*` variables are compiled into the client bundle, and the Content-Security-Policy is generated from `NEXT_PUBLIC_SUPABASE_URL` when the build runs. Set them in the **build** environment, not only at runtime. A wrong value blocks Supabase requests in the browser. After changing one, rebuild.

Do not commit these values or store them in `.env` files in the repository. `.env*` files are ignored by git, except `.env.example`.

**Multiple instances.** If you run several copies of the server (containers, a load balancer, rolling deploys), each copy must share the same `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY`. Otherwise a form submitted to one copy fails on another with "Failed to find Server Action". Generate it once with `openssl rand -base64 32`. Next.js documents this requirement in its self-hosting guide.

## 6. Build and start

```bash
npm ci
npm run build
npm run start
```

`npm run start` reads the port from the `PORT` environment variable, which hosting platforms normally set, and listens on all network interfaces. Run the build with the production environment variables in place.

On a platform that builds for you, use the same build and start commands with the same environment.

### Health check

Configure the platform's health check to request `GET /api/health`. It returns `200` with `{"status":"ok"}` and does not touch the database or any secret, so a database outage does not restart the web process. It is reachable without signing in.

## 7. Schedule the reminder job (owner)

The reminder route must be called regularly. Configure your scheduler to send:

```
GET https://<your-origin>/api/cron/reminders
Authorization: Bearer <CRON_SECRET>
```

A five-minute schedule is a reasonable starting point; a reminder can fire up to five minutes late. The repository does not include scheduler configuration, because each host provides its own scheduling. Without this job, reminders are never dispatched.

## 8. Smoke test after deployment

1. `GET /api/health` returns `200`.
2. Open `/login`. The sign-in form appears.
3. Open `/dashboard` while signed out. You are redirected to `/login`.
4. `POST /api/reports` while signed out returns `401` with a JSON body.
5. Sign up with a real inbox, enter the code, and create a school.
6. Check the security headers in the browser's network panel. `Content-Security-Policy` should include your Supabase origin.
7. Call `GET /api/cron/reminders` without a token. It should be refused.

Record the results in [BUILD_STATUS.md](../BUILD_STATUS.md).

## What was checked locally

On the development machine, `npm run build` succeeded and `PORT=3200 npm run start` served:

- `GET /api/health`: `200`, `{"status":"ok"}`, `Cache-Control: no-store`
- `GET /login`: `200`
- `POST /api/reports` without a session: `401`
- `GET /dashboard` without a session: `307` to `/login`

That shows the production server starts and routes behave as designed. It does not show that any hosting platform works.

## Streamlit dashboard

`streamlit_app.py` at the project root is an analytics dashboard that reads the same Supabase data as the web app. It does not replace the web app. The Next.js app still runs on a Node host, because Streamlit cannot run Next.js.

**What it shows**

- Staff (school admins and teachers): subject averages, grade distribution, weekly attendance for one class (last 12 weeks), and assignment statistics. These come from the four `analytics_*` database functions.
- Students: their own published term grades.

**Security**

- Sign-in uses the same Supabase account as the web app. Accounts whose email is not confirmed are refused.
- Every query runs with the signed-in user's access token, so row-level security decides what each user sees. The analytics functions are `security invoker`, so they only add up rows the user can already read.
- The dashboard uses only the publishable key. At startup it refuses a secret key (`sb_secret_…` or a legacy `service_role` JWT). Do not give it `SUPABASE_SECRET_KEY`.
- It performs no writes.

**Settings**

Two values, from Streamlit secrets or environment variables:

| Setting                                | Value                                                 |
| -------------------------------------- | ----------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | Project URL. `http://` is allowed only for localhost. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key.                                      |

For a local run, copy `.streamlit/secrets.toml.example` to `.streamlit/secrets.toml` and fill in the values. Git ignores that file.

**Run and test locally**

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
cp .streamlit/secrets.toml.example .streamlit/secrets.toml   # then add the real values
.venv/bin/streamlit run streamlit_app.py
.venv/bin/python -m pytest
```

**Deploy on Streamlit Community Cloud** (owner)

1. Make sure the latest commit is on GitHub. A private repository needs the Streamlit GitHub app to be authorized for it.
2. Create an app from the repository with main file path `streamlit_app.py`. The root `requirements.txt` is installed automatically.
3. In the app's advanced settings, choose Python 3.14, the version the first deploy ran on. Altair 5.5 fails to import on Python 3.14, so `requirements.txt` pins Streamlit 1.52.2 and Altair 6.4.0.
4. Paste the two settings into the app's Secrets box, with real values. Use the publishable key only.
5. Set the app's sharing so that only the intended people can open it. The dashboard shows school data after sign-in.

**Not verified**

- Sign-in and queries against a live Supabase project, including what row-level security returns to each role.
- The pinned requirements on Python 3.14. They were checked against package metadata, not installed and run on that version in this environment.
- A Streamlit Community Cloud deployment after the Altair fix.

## Rollback

- Application: redeploy the previous build.
- Database: write a compensating migration. Restore from backup only if data was damaged.

## Operational notes

- Keep the secret key, `CRON_SECRET` and `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` out of logs.
- Watch the cron job; a failing job means reminders stop.
- Supabase backups and retention are set in the Supabase dashboard and are the owner's responsibility.
