# Email setup: Resend through Supabase

GradePilot sends no email from application code. Supabase Auth sends the sign-up, recovery and email-change codes, and Supabase is configured to use Resend as its SMTP server. The Resend API key lives only in the Supabase dashboard. It is never placed in this repository, in `.env` files, or in any browser-side code.

Values in this guide come from `supabase/config.toml` and the Supabase and Resend dashboards. Dashboard labels can change, so check them against the current screens. Anything marked **owner** needs an account or DNS access that only the project owner has.

## 1. Resend account and sending domain (owner)

1. Create a Resend account and add a sending domain, for example `yourdomain.example`.
2. Resend shows DNS records for the domain. Add the records it provides at your DNS host. Typically this is an SPF TXT record, DKIM records, and optionally a return-path record. **Copy the values from Resend exactly.**
3. Wait for Resend to show the domain as verified.

## 2. DMARC (owner)

Add a TXT record at `_dmarc.yourdomain.example`, starting in monitoring mode:

```
v=DMARC1; p=none; rua=mailto:dmarc-reports@yourdomain.example
```

After reviewing reports, move to `p=quarantine` and then `p=reject`. Replace the reporting address with one you control.

## 3. Resend API key (owner)

1. In Resend, create an API key with permission to send email.
2. Store it in your password manager.
3. Enter it only as the SMTP password in Supabase (step 4). Do not put it in this repository, `.env.local`, or any hosting environment variable used by the application.

## 4. Supabase custom SMTP (owner)

In the Supabase dashboard, open **Project Settings → Authentication → SMTP Settings** (labels may vary) and enable custom SMTP:

| Field        | Value                                                                         |
| ------------ | ----------------------------------------------------------------------------- |
| Sender email | An address on your verified domain, for example `no-reply@yourdomain.example` |
| Sender name  | `GradePilot`                                                                  |
| Host         | `smtp.resend.com`                                                             |
| Port         | The SMTP port Resend documents (`465` as used in `supabase/config.toml`)      |
| Username     | `resend`                                                                      |
| Password     | Your Resend API key                                                           |

Save, then send a test email from the dashboard if it offers one.

## 5. URL configuration

Open **Authentication → URL Configuration**:

- **Site URL:** the production origin, for example `https://gradepilot.yourdomain.example`. It must match `NEXT_PUBLIC_SITE_URL`.
- **Redirect URLs:** add `<origin>/auth/callback`. For local development, also add `http://localhost:3000/auth/callback`. `supabase/config.toml` has the local equivalent.

Sign-up uses `emailRedirectTo` for `<site>/auth/callback?next=/onboarding`. If that URL is not allow-listed, Supabase will not redirect correctly.

## 6. Email codes and security settings

Open **Authentication → Sign In / Providers → Email** (labels may vary) and set:

- **Confirm email:** on. Without it, sign-up returns a session immediately, and the app's unverified-account gate is bypassed.
- **OTP length:** 6.
- **OTP expiry:** 900 seconds (15 minutes). The email templates say 15 minutes, so keep these in step.
- **Secure email change:** on. Required for the two-address confirmation in account settings.
- **Minimum password length:** 10. Require lowercase, uppercase and digits. This matches `passwordSchema` in `src/lib/validations/common.ts`.

Under **Rate limits**, review the defaults for email sending and verification. The local `supabase/config.toml` values are for development only.

## 7. Email templates

Open **Authentication → Email Templates**. For each template, set the subject and paste the HTML from the repository:

| Template             | Subject (from `supabase/config.toml`)     | File                                   |
| -------------------- | ----------------------------------------- | -------------------------------------- |
| Confirm sign up      | Your GradePilot verification code         | `supabase/templates/confirmation.html` |
| Reset password       | Your GradePilot password reset code       | `supabase/templates/recovery.html`     |
| Change email address | Confirm your new GradePilot email address | `supabase/templates/email_change.html` |

Each template must show `{{ .Token }}`, the six-digit code. Supabase's default templates use a link, and the application's code screens need the code. The three repository templates each contain `{{ .Token }}` twice. Check that the code is visible in the rendered email.

## 8. Optional: CAPTCHA (owner)

1. Create a Cloudflare Turnstile widget and copy its site key and secret key.
2. In Supabase, enable CAPTCHA protection and enter the Turnstile secret key.
3. Set `NEXT_PUBLIC_TURNSTILE_SITE_KEY` in the application environment to the site key.

Turnstile does nothing unless both steps are done. The application only forwards the token.

## 9. Test the flow (staging project recommended)

1. Sign up with an inbox you control.
2. Confirm the code arrives within a minute, and check spam.
3. Enter the code on `/verify-email`. Confirm you reach onboarding.
4. Run password recovery with the same inbox.
5. In the message headers, check that SPF and DKIM pass for your domain.

Record the results in [BUILD_STATUS.md](../BUILD_STATUS.md). Nothing in this repository has been tested against a live Supabase project or a live Resend account.

## Troubleshooting

- **No email arrives:** check the Supabase logs and Resend's sending logs. A sender address that is not on the verified domain is the most common cause.
- **Authentication failed when sending:** the SMTP username or password is wrong. Check the username is `resend` and the password is the current API key.
- **The code is missing from the email:** the template does not contain `{{ .Token }}`. Re-paste the template from the repository.
- **Codes expire immediately:** the OTP expiry in Supabase does not match the email wording. Check step 6.
- **Email change never completes:** Secure email change is off. Turn it on (step 6).
- **"Too many attempts":** the throttle described in [authentication.md](authentication.md) has triggered. Wait for the window to pass.
