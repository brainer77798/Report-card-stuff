# GradePilot PHP auth backend (stage 1)

This service runs the sign-up, email-verification and password-recovery flows for GradePilot. It has no
Composer dependencies. It needs PHP 8.2 or newer with the `curl`, `json` and `mbstring` extensions. It was built
and tested with PHP 8.6.1 (Homebrew).

## How the pieces fit

- **Supabase** still owns the accounts, passwords, sessions and row-level security. Nothing in the database changes.
- **PHP (this folder)** creates each six-digit code with Supabase's admin API (`/auth/v1/admin/generate_link`).
  That call sends no email. PHP then sends the code through **Resend** itself. Supabase's own SMTP is not used for
  these emails.
- **Next.js** keeps the screens, the cookies and the rate limits. Its server actions call PHP over localhost. When
  PHP returns a verified session, Next.js stores it with `supabase.auth.setSession`.

The Supabase secret key and the Resend key are used only on the PHP side. Neither reaches the browser.

## Setup

All settings live in the project's `.env.local`, which Next.js and PHP both read. Add these lines yourself. Do
not paste keys into chat.

```bash
# 1. Make a shared secret for PHP and Next.js to use. Copy the output into the next step.
openssl rand -hex 32
```

Add these lines to `.env.local` in the project root:

```text
SUPABASE_SECRET_KEY=paste the secret key from Supabase (see below)
BACKEND_SHARED_SECRET=paste the value from the openssl command
BACKEND_URL=http://127.0.0.1:8080
```

- Get the secret key from the Supabase dashboard, under Project Settings, then API Keys. Use a key you
  created after revoking the keys that were pasted into chat earlier.
- `RESEND_API_KEY` is already in `.env.local`, so PHP reads it from there.
- `MAIL_FROM` is optional. It defaults to `GradePilot <onboarding@resend.dev>`, the Resend test sender. Real
  delivery to other addresses needs a verified domain (see "Email limits" below).

Then start both servers, each in its own terminal:

```bash
npm run backend:php   # PHP on http://127.0.0.1:8080
npm run dev           # Next.js on http://localhost:3000 (restart it after editing .env.local)
```

## Endpoints

Every route except `/health` needs the header `X-Backend-Key: <BACKEND_SHARED_SECRET>`. Send JSON with
`Content-Type: application/json`.

| Method and path                              | Body                                     | Success                           | What it does                                                                        |
| -------------------------------------------- | ---------------------------------------- | --------------------------------- | ----------------------------------------------------------------------------------- |
| `GET /health`                                | none                                     | `200 {"status":"ok"}`             | Liveness check, no key needed                                                       |
| `POST /v1/auth/sign-up`                      | `email, password, fullName, accountType` | `202 {"ok":true}`                 | Creates an unconfirmed account and emails a code                                    |
| `POST /v1/auth/sign-up/verify`               | `email, token`                           | `200 {"ok":true,"session":{...}}` | Checks the code and returns the session tokens                                      |
| `POST /v1/auth/sign-up/resend`               | `email`                                  | `202 {"ok":true}`                 | Sends a new code, one per 60 seconds per address                                    |
| `POST /v1/auth/recovery`                     | `email`                                  | `202 {"ok":true}`                 | Emails a password-reset code                                                        |
| `POST /v1/auth/recovery/verify`              | `email, token`                           | `200 {"ok":true,"session":{...}}` | Checks the reset code and returns the session                                       |
| `POST /v1/auth/email-change/request`         | `currentEmail, newEmail`                 | `202 {"ok":true}`                 | Emails one code to each address, one per 60 seconds per current address             |
| `POST /v1/auth/email-change/confirm-current` | `currentEmail, currentCode`              | `200 {"ok":true}`                 | Step 1 of 2: checks the code sent to the current address. Returns no session        |
| `POST /v1/auth/email-change/confirm-new`     | `newEmail, newCode`                      | `200 {"ok":true,"session":{...}}` | Step 2 of 2: checks the code sent to the new address and returns the session for it |

Failures return `{"error": kind}` with one of these kinds, which Next.js turns into a fixed sentence:
`invalid_input` (422), `invalid_code` (422), `weak_password` (422), `email_taken` (422),
`invalid_current_code` (422), `invalid_new_code` (422), `rate_limited` (429), `cooldown` (429),
`email_send_failed` (502), `server` (502), `network` (503), `unauthorized` (401), `internal` (500). A backend
whose settings are missing or invalid answers `server` (500), and the log names only the missing settings.

Answers never say whether an address has an account. Sign-up for an existing address, and recovery or resend
for an unknown address, return the same success answer and send nothing.

## Tests

```bash
npm run test:php
```

The tests use a fake HTTP transport, so they never reach Supabase or Resend. They cover configuration, input
validation, the code emails, the cooldown, the account-enumeration rules, the HTTP routing and what is kept out
of responses.

## Security notes

- The shared secret is compared with `hash_equals`. Without it, every route except `/health` returns 401.
- The upstream error text is never returned. Logs record only the event name, HTTP status and Supabase error code.
  Logs never contain emails, passwords, codes or keys.
- Passwords go from Next.js to PHP over localhost, then to Supabase over HTTPS. They are not stored or logged.
- Request bodies are limited to 8 KB.
- Cooldowns are kept in `backend-php/storage/`, with a SHA-256 hash of each address as the file name.

## Not done yet (stage 1 gaps)

- **Turnstile** is not checked on the PHP path. It is off in this project. If you turn it on, the Next.js action
  must verify the token before calling PHP.
- **Rate limiting** in PHP is a per-address cooldown only. Next.js still applies its IP and address limits.
- **Hosting**: this runs on localhost. Deploying it needs HTTPS, a process manager and secrets set on the host.

## Email limits

Resend's test sender (`onboarding@resend.dev`) delivers only to the Resend account owner's address. Other
recipients get a refusal, which shows up here as `email_send_failed`. To send to anyone, verify a domain in
Resend and set `MAIL_FROM` to an address on that domain.

## Assumptions to confirm against a live project

These come from the installed `@supabase/auth-js` 2.120.0 source. The REST documentation does not spell them out.

1. `generate_link` with type `signup` for an address that already exists but is unconfirmed. The source does not
   say whether it changes that account's password. Test it with a throwaway address before relying on it.
2. Resend sends use the `magiclink` type. The code for those is verified with `magiclink`, after `signup` is
   tried first. The same check covers both kinds of code.
3. Error bodies use `error_code` (or `code` on newer API versions) with `msg`. The code maps on those fields.
4. Email change needs Supabase's "Secure email change" setting, so both codes are required. The first code is
   checked against the current address and the second against the new address. Each one is verified with type
   `email_change`. The codes come from `generate_link` types `email_change_current` and `email_change_new`.
   Supabase does not send these emails, so the Supabase SMTP settings do not apply to them.
