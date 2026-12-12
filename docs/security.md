# Security

This document describes the security controls in the code, what they rely on, and what is not covered. It is not a certification or a legal compliance statement. A legal review is needed before real student data is handled, and no FERPA, GDPR or similar claim is made here.

## Trust boundaries

- **Browser:** untrusted. It receives only the publishable Supabase key, the Turnstile site key and the public site URL.
- **Application server:** trusted to run server actions and route handlers, using the signed-in user's session.
- **Database (Postgres with RLS):** the final authority for who can read or change each row and column.
- **Secret key holder:** only the server, and only for rate limiting and the reminder job.

## Access control

1. Page guards (`requireContext`) redirect or return `notFound()` for roles that should not see a page.
2. Server actions call `authorize(action)` before any read or write. Unknown or unauthorized actions are refused.
3. RLS policies on every application table restrict rows by school membership and role. Helper functions in the `private` schema are not exposed through the API.
4. Column-level grants stop writes to protected columns, even by a user who can reach the table. Attendance and notifications are examples.
5. Published grades change only through `correct_grade`, which requires a reason and writes a history row. Triggers block other changes.
6. Students see only their own records, only published grades, and only assignments in their own enrolments.

Access control is tested with RLS and workflow tests in `tests/integration`; see [testing.md](testing.md). Those tests run on PGlite with stubbed Supabase roles and have not been run against the live project.

## Authentication

- Six-digit email codes for sign-up and recovery, sent through Supabase.
- Unconfirmed accounts cannot open protected pages (`/auth/unverified`).
- Account-enumeration protection: sign-up and password reset return the same response whether or not the account exists.
- Recovery requires a second, httpOnly gate cookie (`gp_recovery_ok`) before a password can be set.
- Pending email addresses for sign-up, recovery and email change are kept in httpOnly cookies for 30 minutes, not in client storage.
- Rate limits on sign-in, sign-up, verification, recovery, password change, email change and report generation. See [authentication.md](authentication.md).
- Optional CAPTCHA via Turnstile, enforced by Supabase when configured there.

## Secrets

- `SUPABASE_SECRET_KEY` and `CRON_SECRET` are read only on the server. The `server-only` package prevents the modules that use them from being imported into client code.
- The Resend API key is held only in the Supabase dashboard. The application never sends email itself.
- No secret is committed. `.env*` files are ignored, except `.env.example`, which contains placeholders only.
- `NEXT_PUBLIC_*` variables are public by design.

## Browser protections

Set in `next.config.ts` and applied to every route:

- `Content-Security-Policy`: `default-src 'self'`; scripts from `'self'`, inline scripts and (in development only) `'unsafe-eval'`, plus Cloudflare Turnstile; connections to `'self'` and the Supabase origin; `frame-ancestors 'none'`; `object-src 'none'`; `base-uri 'self'`; `form-action 'self'`.
- `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` disabling camera, microphone and geolocation, and `Strict-Transport-Security` with a two-year lifetime.
- `poweredByHeader` is disabled.

**Known weakness:** scripts may run inline (`'unsafe-inline'`) because this Next.js setup needs it for hydration. A nonce-based policy would remove that. It is a deliberate, documented trade-off.

## Files and attachments

- Attachments are stored in a private bucket with a path of `{schoolId}/{assignmentId}/{file}`.
- The server checks the path prefix, the MIME type (allow-list), and the size (10 MB) before registering an upload. If the database insert fails, the stored object is removed.
- Downloads use 300-second signed URLs, created on the server for users who pass the access check.
- File names are normalised to safe characters before storage.
- Object policies in the storage migration restrict access by school and enrolment.

## Exports

- CSV and XLSX cells that begin with `=`, `+`, `-` or `@` are prefixed so spreadsheet applications do not run them as formulas.
- Students can request reports only for themselves. The server checks this against the signed-in user.
- Each generated report is logged in `report_exports`.
- Report generation is rate-limited.

## Audit trail

Database triggers write to `audit_logs` for changes to schools, memberships, invitations and grade publications. Grade changes also go to `grade_history`. The audit log page is read-only and is limited to platform and school administrators.

The audit trail is not tamper-evident. Someone with database administrator access could change it.

## Known gaps

- No multi-factor authentication.
- No account deletion. Users can export their own data as JSON.
- The shared rate limiter needs `SUPABASE_SECRET_KEY`; without it, limits are per process.
- The CAPTCHA token is verified by Supabase only.
- The CSP allows inline scripts.
- The application has not had an independent security review or penetration test.
- Live-project RLS and storage policies have not been tested against the real API roles.
- Backups, retention and data-subject requests depend on the owner's Supabase and hosting configuration.

## Reporting a vulnerability

There is no public security contact yet. The owner should add one before launch.
