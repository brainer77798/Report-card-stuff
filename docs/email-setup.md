# Email setup: codes sent by the PHP backend through Resend

GradePilot's sign-up, password-recovery and email-change codes are created by the PHP backend in `backend-php/`. For each code, the backend asks Supabase for a six-digit one-time code with the admin API (`generate_link`), then sends the message itself through the Resend HTTP API. Supabase's own email sending (SMTP) is not used for these codes.

The Resend API key is server-only. It lives in `.env.local` for local runs and in the server's environment in production. It never goes into browser code or into a `NEXT_PUBLIC_*` variable.

Anything marked **owner** needs an account or DNS access that only the project owner has.

## 1. Resend account and sending domain (owner)

1. Create a Resend account.
2. To send to anyone, add a sending domain, for example `yourdomain.example`. Resend shows DNS records (SPF, DKIM and optionally a return-path record). Copy them exactly.
3. Wait for Resend to show the domain as verified.

Until a domain is verified, Resend delivers only to the account owner's address, and only from `onboarding@resend.dev`. That is the backend's default sender.

## 2. DMARC (owner)

Add a TXT record at `_dmarc.yourdomain.example`, starting in monitoring mode:

```
v=DMARC1; p=none; rua=mailto:dmarc-reports@yourdomain.example
```

After reviewing reports, move to `p=quarantine` and then `p=reject`. Replace the reporting address with one you control.

## 3. Resend API key (owner)

1. In Resend, create an API key with permission to send email.
2. Local development: put it in `.env.local` as `RESEND_API_KEY=`.
3. Production: set it as an environment variable on the server that runs the PHP backend.

It is read only by `backend-php/src/Config.php`. Do not add it to any `NEXT_PUBLIC_*` variable.

## 4. Sender address

`MAIL_FROM` sets the sender. Set it to an address on your verified domain, for example `GradePilot <no-reply@yourdomain.example>`, in `.env.local` or on the server. If it is not set, the backend uses `GradePilot <onboarding@resend.dev>`.

## 5. Supabase URL configuration (owner)

Open **Authentication → URL Configuration** in the Supabase dashboard.

- **Site URL:** the production origin, for example `https://gradepilot.yourdomain.example`. It should match `NEXT_PUBLIC_SITE_URL`.

The app does not use email redirect links. The codes are typed into the app, so no redirect allow-list is needed. `supabase/config.toml` lists `http://localhost:3000` for local development.

## 6. Supabase email and code settings (owner)

Open **Authentication → Sign In / Providers → Email** (labels may vary) and set:

- **Confirm email:** on. Without it, sign-up returns a session immediately, and the app's unverified-account check is bypassed.
- **OTP length:** 6. Supabase generates the codes that the backend emails, so this must match the six-digit input on the screens.
- **OTP expiry:** 900 seconds (15 minutes). The email text says 15 minutes, so keep them in step.
- **Secure email change:** on. The two-step email change in account settings relies on it.
- **Minimum password length:** 10, with lowercase, uppercase and digits. This matches `passwordSchema` in `src/lib/validations/common.ts`.

Review the rate limits for email sending and verification under the same section. The values in `supabase/config.toml` are for local development.

## 7. Email wording

The subjects and bodies are written in `backend-php/src/Mail/Templates.php`. Each code email states the 15-minute expiry. The files in `supabase/templates/` are not used by the current flows.

## 8. Optional: CAPTCHA (owner)

1. Create a Cloudflare Turnstile widget and copy its site key and secret key.
2. In Supabase, enable CAPTCHA protection and enter the Turnstile secret key.
3. Set `NEXT_PUBLIC_TURNSTILE_SITE_KEY` in the application environment to the site key.

Turnstile does nothing unless both steps are done. The application only forwards the token. The auth calls are made by the PHP backend, so check whether the token reaches it before relying on this in production.

## 9. Test the flow (staging project recommended)

1. Sign up with an inbox you control. Check that the code arrives from your `MAIL_FROM` address, and check spam.
2. Enter the code on `/verify-email`. Confirm you reach onboarding.
3. Run password recovery with the same inbox.
4. Run an email change: the code goes to the current address first, then to the new one.
5. In the message headers, check that SPF and DKIM pass for your domain.

Record the results in [BUILD_STATUS.md](../BUILD_STATUS.md). Nothing in this repository has been tested against a live Resend account.

## Troubleshooting

- **No email arrives:** check the Resend sending logs first. Messages to any address other than the account owner's fail until a domain is verified.
- **Every backend request returns 500:** a required setting is missing, for example `RESEND_API_KEY`, `SUPABASE_SECRET_KEY` or a `BACKEND_SHARED_SECRET` shorter than 32 characters. The backend fails closed and does not say which one; check the list in `backend-php/src/Config.php`.
- **Codes expire immediately:** the OTP expiry in Supabase does not match the 15 minutes in the email. Check step 6.
- **Email change never completes:** Secure email change is off. Turn it on (step 6).
- **"Too many attempts":** the throttle described in [authentication.md](authentication.md) has triggered. Wait for the window to pass.
