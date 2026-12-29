# Moving GradePilot to a new environment

This guide covers moving the project to a new machine or IDE, such as Google Antigravity. Start from the GitHub repo, not from a copy of this folder.

## 1. Clone from GitHub

Don't copy this folder's `.git`. Its history uses SHA-1, while the GitHub repo uses SHA-256, so pushes from it fail. Its `origin` also points to a repo that isn't the project.

```bash
git clone https://github.com/brainer77798/Report-card-stuff.git gradepilot
```

Clone `main`. It has the full current project.

## 2. Copy `.env.local` by hand

`.env.local` is git-ignored, so the clone won't include it. Copy it through a private channel. Never paste its values into chat or commit them.

Check these names before you rely on the copy:

| Name                                                | State to expect                                                                     |
| --------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`                          | The hosted project URL                                                              |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`              | The hosted publishable key. The template's local key won't work with the hosted URL |
| `SUPABASE_SECRET_KEY`                               | Server only. Copy from the Supabase dashboard                                       |
| `RESEND_API_KEY`                                    | Server only. Copy from Resend                                                       |
| `BACKEND_SHARED_SECRET`                             | Server only. The app and the PHP backend both read it from this file                |
| `CRON_SECRET`, `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` | Optional. Needed only for the cron endpoint or several server instances             |

Delete `.env.local.bak` after you copy it, because it holds the same values.

## 3. Install dependencies

Don't copy `.venv` or `node_modules`. Both contain paths from the old machine.

```bash
npm ci
```

```bash
python3.14 -m venv .venv && .venv/bin/python -m pip install -r requirements-dev.txt
```

You need Node 20.9 or newer, Python 3.14, and PHP on the PATH for the auth backend. The project was last run with Node 26.13.1, PHP 8.6.1 and Python 3.14.11.

## 4. Link Supabase

The Supabase CLI link is local state. It doesn't carry over, and this folder doesn't have one.

```bash
npx supabase login
```

```bash
npx supabase link --project-ref dpbwkdeluehxobczsybo
```

Run a dry run and read its output before any real push. Don't run `npx supabase functions deploy` or `npx supabase config push`.

```bash
npx supabase db push --remote --dry-run
```

## 5. Start the services

Run each one in its own terminal:

```bash
npm run backend:php
```

```bash
npm run dev
```

```bash
scripts/run-dashboard.sh
```

Check them:

- The auth backend: `curl -s http://127.0.0.1:8080/health`. It prints `"configured":true` once `SUPABASE_SECRET_KEY` is set.
- The web app: http://localhost:3000
- The dashboard: http://localhost:8501. Start it with `scripts/run-dashboard.sh`, not `streamlit run` directly. The launcher is the only path that reads the two public settings from `.env.local`.

## 6. Verify

Run these and expect each to pass:

```bash
npm test
```

```bash
npm run typecheck
```

```bash
npx eslint src tests scripts
```

```bash
npm run build
```

```bash
.venv/bin/python -m pytest
```

```bash
npm run test:php
```

Don't treat `npm run lint` or `npx prettier --check .` as pass/fail gates. They failed on older files in this folder. [docs/run-locally.md](docs/run-locally.md) explains which checks to use.

## 7. Still open

- Sign-in fails with "The sign-in service had a problem" until `SUPABASE_SECRET_KEY` and `RESEND_API_KEY` are set.
- Sign-in and the dashboard's data views haven't been tested end to end with a real account.
- Review the Supabase migration dry run before any real push. Then update `BUILD_STATUS.md`.
- `git push` needs access to the `brainer77798` GitHub account on the new machine.
- Leave `package.json.other-project` and `package-lock.other-project.json` behind. They belong to a different project.
- The older files from the project's first history are on the `archive/legacy-local-tree` branch of the GitHub repo. They are not on `main`.
