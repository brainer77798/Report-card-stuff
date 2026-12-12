# Authentication

Authentication uses Supabase Auth. The application adds six-digit email codes, throttling, a gated password-reset step and a confirmed-email requirement. Email delivery is configured in Supabase, not in application code; see [email-setup.md](email-setup.md).

## Flows

### Sign up

1. `/signup` submits the form to `signUp`. Supabase creates the account and sends a confirmation email containing `{{ .Token }}`, the six-digit code.
2. The server stores the address in an httpOnly `gp_pending_signup` cookie (30 minutes) and returns success.
3. `/verify-email` asks for the code and calls `verifyOtp({ type: 'signup' })`.
4. On success the user has a session and continues to onboarding.

If the address already exists, the response is identical to success, so the form cannot be used to find accounts.

### Resend a sign-up code

`resend` runs after a 60-second cooldown. The cooldown is enforced by the server (one request per address per 60 seconds) and by the browser timer. Supabase also enforces `max_frequency = 60s` between emails to the same user.

### Sign in

`signInWithPassword` runs on `/login`. Signed-in users who open a guest-only page (login, sign-up, verification, recovery) are redirected to `/dashboard`.

An account whose email is not confirmed is sent to `/auth/unverified` and cannot open protected pages.

### Password recovery

1. `/forgot-password` calls `resetPasswordForEmail`. The response is the same whether or not the account exists.
2. The address is stored in the `gp_pending_recovery` cookie.
3. `/verify-recovery` calls `verifyOtp({ type: 'recovery' })`.
4. On success the server sets the httpOnly `gp_recovery_ok` cookie. Without it, `/reset-password` cannot be used.
5. `/reset-password` calls `updateUser({ password })`, then the gate cookie is cleared.

Recovery codes are sent to the same address that is stored in the pending cookie. Resending uses the same cooldown as sign-up.

### Change password (signed in)

`changePasswordAction` re-checks the current password with `signInWithPassword`, then calls `updateUser({ password })`. Limit: 5 attempts per 15 minutes per user.

### Change email (signed in)

1. `requestEmailChangeAction` calls `updateUser({ email })`. The address is stored in `gp_pending_email_change`. Limit: 3 requests per hour per user.
2. With Supabase's **Secure email change** enabled (`double_confirm_changes = true`), Supabase sends a code to the current address and to the new address.
3. `confirmEmailChangeAction` calls `verifyOtp({ type: 'email_change' })` for each address. Limit: 10 attempts per 15 minutes per user.
4. `cancelEmailChangeAction` clears the pending state.

Without Secure email change, the second confirmation does not happen. Keep it enabled.

### Sign out

Sign-out clears the Supabase session cookies.

## Session handling

- `src/proxy.ts` runs on every request except static assets. It calls `getClaims()`, which validates the JWT signature locally and refreshes expired tokens.
- Layouts and server pages call `getUser()` through `getAuthUser`, which verifies the user with Supabase. Cached per request.
- Protected paths are listed in `src/lib/supabase/proxy.ts`. Public paths include `/login`, `/signup`, `/verify-email`, `/forgot-password`, `/verify-recovery`, `/privacy`, `/terms`, `/auth/*` and `/api/cron/*`.
- Session lifetime follows `supabase/config.toml`: JWT expiry 3600 seconds, refresh-token rotation enabled. Production values are set in the Supabase dashboard.

## Throttling

Each limit is per IP and per email address. Hashed identifiers are stored so the `rate_limits` table never holds raw emails or addresses.

| Action                               | Per IP      | Per email | Window                           |
| ------------------------------------ | ----------- | --------- | -------------------------------- |
| Sign up                              | 10          | 4         | 1 hour                           |
| Verify sign-up code                  | 30          | 8         | 15 minutes                       |
| Resend sign-up code                  | 20          | 6         | 1 hour (plus 60-second cooldown) |
| Sign in                              | 30          | 10        | 10 minutes                       |
| Password recovery request and resend | 10          | 4         | 1 hour (plus 60-second cooldown) |
| Verify recovery code                 | 30          | 8         | 15 minutes                       |
| Change password                      | 5 per user  |           | 15 minutes                       |
| Request email change                 | 3 per user  |           | 1 hour                           |
| Confirm email change                 | 10 per user |           | 15 minutes                       |
| Generate a report                    | 30 per user |           | 1 hour                           |

The shared counter is in the database and is used only when `SUPABASE_SECRET_KEY` is set. Without it, a per-process memory counter is used, which is not shared between instances. Supabase applies its own limits in addition.

## CAPTCHA

When `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is set, the form shows a Turnstile widget. The token is passed to Supabase Auth as `captchaToken` on sign-up, sign-in, resend and reset. Supabase verifies it with the Turnstile secret, configured in the Supabase dashboard. The application does not call Turnstile's verification API itself.

## Error messages

Failures that depend on whether an account exists are never shown. Captcha and network failures are shown, because they do not depend on the account. Rate-limit messages do not say whether an address exists.

## Known limits

- Live Supabase Auth behaviour is not verified by automated tests in this repository.
- There is no multi-factor authentication.
- There is no account deletion.
