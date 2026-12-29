# Run GradePilot locally

GradePilot has three parts that run on your Mac, plus one hosted service:

| Part                | What it is                                                          | Address                                  | Start with                 |
| ------------------- | ------------------------------------------------------------------- | ---------------------------------------- | -------------------------- |
| Web app             | Next.js 16 (App Router)                                             | http://localhost:3000                    | `npm run dev`              |
| Auth backend        | PHP 8.6 in `backend-php/`: sign-up, recovery and email-change codes | http://127.0.0.1:8080                    | `npm run backend:php`      |
| Analytics dashboard | Streamlit in `streamlit_app.py`                                     | http://localhost:8501                    | `scripts/run-dashboard.sh` |
| Database and auth   | Supabase project `dpbwkdeluehxobczsybo` (hosted)                    | https://dpbwkdeluehxobczsybo.supabase.co | nothing to run             |

The web app and the dashboard both read the same Supabase project, and the PHP backend sends the sign-up codes through Resend. Running the database locally would need Docker, which this Mac does not have, so the examples below use the hosted project.

## 1. Requirements

- **Node.js 20.9 or newer** (`package.json` sets this). Checked here with Node 26.
- **PHP 8.x** with the CLI (`php -v`). Checked here with PHP 8.6.
- **Python 3.14.** Streamlit Community Cloud runs 3.14, and the dashboard was tested on it. Check with `python3.14 --version`.
- **Git**, and access to the GitHub repository if you pull from it.

## 2. One-time setup

Run these from the project folder.

```bash
npm install
```

Create the Python environment. The dashboard needs it, and so does the Python test suite:

```bash
python3.14 -m venv .venv
.venv/bin/python -m pip install -r requirements-dev.txt
```

Create `.env.local` from the template, then fill it in:

```bash
cp -n .env.example .env.local
```

`cp -n` copies the template only when `.env.local` does not exist yet. A plain `cp` would overwrite the values you already filled in, which is what emptied the file here. `.env.local` is git-ignored. Never commit it. Fill in these values:

| Name                                   | Where the value comes from                                                                                              | Used by                          |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | Supabase dashboard → Project Settings → API. Example: `https://dpbwkdeluehxobczsybo.supabase.co`                        | Web app, dashboard               |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | The same page. It starts with `sb_publishable_`                                                                         | Web app, dashboard               |
| `SUPABASE_SECRET_KEY`                  | The same page, "Secret keys". It starts with `sb_secret_`. **Server only, never `NEXT_PUBLIC_`**                        | PHP backend, web app server code |
| `NEXT_PUBLIC_SITE_URL`                 | `http://localhost:3000` for local runs                                                                                  | Web app                          |
| `BACKEND_URL`                          | `http://127.0.0.1:8080`                                                                                                 | Web app                          |
| `BACKEND_SHARED_SECRET`                | Generate it with `openssl rand -hex 32`. Use the same value for the web app and the PHP backend. At least 32 characters | Web app, PHP backend             |
| `RESEND_API_KEY`                       | Resend dashboard → API Keys. Server only                                                                                | PHP backend                      |
| `MAIL_FROM`                            | Optional. Leave unset for local tests, which then send from `onboarding@resend.dev`                                     | PHP backend                      |
| `CRON_SECRET`                          | Optional for local runs. Shared secret for `/api/cron/reminders`. At least 32 characters                                | Web app                          |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY`       | Optional. Leave empty unless you use Cloudflare Turnstile                                                               | Web app                          |
| `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY`   | Optional locally. Needed only when several server instances run                                                         | Web app                          |

Do not paste any of these values into chat, into a commit or into a doc.

Two things matter for the dashboard:

- **Streamlit does not read `.env.local`.** `scripts/run-dashboard.sh` copies the two public settings from it, and nothing else.
- **Or skip the script:** copy `.streamlit/secrets.toml.example` to `.streamlit/secrets.toml` (git-ignored), fill in the two public values, and run `.venv/bin/streamlit run streamlit_app.py`. Streamlit reads that file automatically.
- **The dashboard refuses a secret key** in `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Put only the `sb_publishable_` key there.

## 3. Daily run

Open three terminals in the project folder.

**Terminal 1: the auth backend**

```bash
npm run backend:php
```

It listens on 127.0.0.1:8080 and reads `.env.local` itself.

**Terminal 2: the web app**

```bash
npm run dev
```

Open http://localhost:3000.

For a production-style run, use this instead of `npm run dev`:

```bash
npm run build
npm run start -- -H 127.0.0.1 -p 3000
```

**Terminal 3: the dashboard**

```bash
scripts/run-dashboard.sh
```

Open http://localhost:8501. The script loads the two public settings from `.env.local`, then starts Streamlit. To use another port, pass it through: `scripts/run-dashboard.sh --server.port 8600`.

Stop any terminal with Ctrl+C. If a port is already in use, another copy is still running. Find it with `lsof -nP -iTCP:3000 -sTCP:LISTEN` and stop it.

## 4. Check that each part is up

```bash
curl -s http://localhost:3000/api/health
curl -s http://127.0.0.1:8080/health
curl -s http://localhost:8501/_stcore/health
```

| Check        | Expected                                                                                                                                                              |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web app      | `200` from `/api/health`. `/login` and `/signup` also return `200`                                                                                                    |
| Auth backend | `{"status":"ok","configured":true}` once `SUPABASE_SECRET_KEY` and `RESEND_API_KEY` are set. Until then it says `"configured":false`, and every request returns `500` |
| Dashboard    | `ok`. The page shows the sign-in form                                                                                                                                 |

The auth backend returns `500` until its settings are complete. This is deliberate: it fails closed.

## 5. Tests

```bash
npm run typecheck
npm test
npm run test:php
.venv/bin/python -m pytest
npx eslint src tests scripts
```

| Command                        | What it covers                                                                    | Last result     |
| ------------------------------ | --------------------------------------------------------------------------------- | --------------- |
| `npm run typecheck`            | TypeScript across the app                                                         | Passes          |
| `npm test`                     | 177 tests: 106 unit, 71 database (in-memory Postgres running the real migrations) | 177 of 177 pass |
| `npm run test:php`             | PHP backend: sign-up, recovery, email change, validation, throttling              | 44 of 44 pass   |
| `.venv/bin/python -m pytest`   | Dashboard: configuration, data, shaping and the Streamlit page                    | 37 of 37 pass   |
| `npx eslint src tests scripts` | Lint for the app, tests and scripts                                               | Passes          |

Two commands fail for reasons outside the app:

- `npm run lint` checks the whole project. It fails on 644 problems, all in older files that are not part of the app: `js/`, `verify/`, the root `test_*.js` files, `server.js`, `fake-supabase.js` and `supabase/functions/`. Use `npx eslint src tests scripts` for the app.
- `npx prettier --check .` fails on older files: the `js/` folder, `scripts/*.js`, `supabase/functions/`, and some root guides. Use `npx prettier --check src tests docs` for the app.

`npm run test:e2e` runs nothing, because the repository has no browser test files yet.

## 6. Supabase

The CLI is a dev dependency (`npx supabase`). Log in and link once:

```bash
npx supabase login
npx supabase link --project-ref dpbwkdeluehxobczsybo
```

`login` opens a browser and waits for you to press Enter. `link` asks for the database password, which you type yourself.

Before any push to the hosted project, check the plan:

```bash
npx supabase db push --remote --dry-run
```

Only run `npx supabase db push --remote` after the dry run lists exactly the migrations you expect. The migrations are in `supabase/migrations/`.

Do not run these yet:

- `npx supabase config push`. `site_url` in `supabase/config.toml` is still `http://localhost:3000`.
- `npx supabase functions deploy`. The functions in `supabase/functions/` are older and use tables this schema does not create.

Local Supabase (`npm run db:start`) needs Docker Desktop. It is not installed on this Mac.

## 7. Email

Sign-up, recovery and email-change codes are sent by the PHP backend through Resend. Until you verify a sending domain, Resend delivers only to the account owner's address. [docs/email-setup.md](email-setup.md) covers the domain, DMARC and the Supabase settings.

## 8. Troubleshooting

| Symptom                                                                                | Cause and fix                                                                                                                                          |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Dashboard says "Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY" | You ran `streamlit run` directly. Use `scripts/run-dashboard.sh`, or export the two variables first                                                    |
| Dashboard says the publishable key "holds a secret key"                                | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` contains an `sb_secret_` key. Replace it with the `sb_publishable_` key                                         |
| Dashboard says "Could not load …. Sign out and sign in again"                          | A query failed. Sign out, sign in and retry. If it repeats, the account may not have a school membership, or the database may not match the migrations |
| Auth backend returns `500` for every request                                           | A required setting is missing, or `BACKEND_SHARED_SECRET` is shorter than 32 characters. Check `.env.local`                                            |
| Auth backend returns `401`                                                             | The request did not send the `X-Backend-Key` header, or it does not match `BACKEND_SHARED_SECRET`                                                      |
| Web app cannot reach the backend                                                       | Terminal 1 is not running, or `BACKEND_URL` is not `http://127.0.0.1:8080`                                                                             |
| Sign-up code never arrives                                                             | Until a Resend domain is verified, only the account owner's address receives mail. Check the Resend sending logs                                       |
| `npm run dev` says port 3000 is in use                                                 | Another copy of the web app is running. Stop it, or run `npm run dev -- -p 3001` and update `NEXT_PUBLIC_SITE_URL` to match                            |
| `supabase` commands fail with "Access token not provided"                              | Run `npx supabase login` and finish it in the browser                                                                                                  |

## 9. What is not tested here

- The dashboard's sign-in and data views need a real teacher or student account on the hosted project. They were not tested.
- Sign-up, recovery and email change against a live Resend account were not tested. The local tests used a fake Supabase and a fake Resend.
- The hosted project's migration state is not confirmed until `npx supabase db push --remote --dry-run` runs against the linked project.
