# Deployment

Nothing has been deployed. Deployment needs the owner's authorization, a Supabase production project, and a Resend sending domain. The steps below have not been run.

## Requirements

- Node.js 20.9 or newer (`engines` in `package.json`).
- A Supabase project for production.
- A host that runs `next start` or builds a Next.js app (any Node host, or a platform with native Next.js support). Hosting is not verified in this repository.

## 1. Create the Supabase project (owner)

Create a production project in the Supabase dashboard. Keep the project URL, the publishable key and the secret key in the owner's password manager.

Do not run `supabase/seed.sql` against this project. It contains fake development data.

## 2. Apply the migrations

With the Supabase CLI installed and logged in:

```bash
supabase link --project-ref <your-project-ref>
supabase db push
```

`db push` applies the migrations in `supabase/migrations` in order. It does not run the seed. Take a backup first if the project already holds data.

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

| Variable                               | Value                                                                 |
| -------------------------------------- | --------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | Production project URL                                                |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Production publishable key                                            |
| `NEXT_PUBLIC_SITE_URL`                 | Public origin, for example `https://gradepilot.yourdomain.example`    |
| `SUPABASE_SECRET_KEY`                  | Production secret key (server only). Needed for shared rate limiting. |
| `CRON_SECRET`                          | A random value of at least 32 characters (server only)                |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY`       | Optional. Turnstile site key.                                         |

Set `NEXT_PUBLIC_*` variables **before the build**. They are compiled into the client bundle, and the Content-Security-Policy is generated from `NEXT_PUBLIC_SUPABASE_URL` at build time. A wrong value blocks Supabase requests in the browser.

Do not commit these values or store them in `.env` files in the repository. `.env*` files are ignored by git, except `.env.example`.

## 6. Build and start

```bash
npm ci
npm run build
npm run start
```

On a platform that builds for you, run the same build command and the same environment.

## 7. Schedule the reminder job (owner)

The reminder route must be called regularly. Configure your scheduler to send:

```
GET https://<your-origin>/api/cron/reminders
Authorization: Bearer <CRON_SECRET>
```

A five-minute schedule is a reasonable starting point; a reminder can fire up to five minutes late. The repository does not include scheduler configuration, because each host provides its own scheduling. Without this job, reminders are never dispatched.

## 8. Smoke test after deployment

1. Open `/login`. The sign-in form appears.
2. Open `/dashboard` while signed out. You are redirected to `/login`.
3. Sign up with a real inbox, enter the code, and create a school.
4. Check the security headers in the browser's network panel. `Content-Security-Policy` should include your Supabase origin.
5. Call `GET /api/cron/reminders` without a token. It should be refused.

Record the results in [BUILD_STATUS.md](../BUILD_STATUS.md).

## Rollback

- Application: redeploy the previous build.
- Database: write a compensating migration. Restore from backup only if data was damaged.

## Operational notes

- Keep the secret key and CRON_SECRET out of logs.
- Watch the cron job; a failing job means reminders stop.
- Supabase backups and retention are set in the Supabase dashboard and are the owner's responsibility.
