<?php

declare(strict_types=1);

namespace GradePilot\Backend\Auth;

use GradePilot\Backend\Http\TransportException;
use GradePilot\Backend\Mail\MailException;
use GradePilot\Backend\Mail\ResendMailer;
use GradePilot\Backend\Mail\Templates;
use GradePilot\Backend\Support\Log;
use GradePilot\Backend\Support\Throttle;
use GradePilot\Backend\Supabase\SupabaseAuth;
use GradePilot\Backend\Supabase\SupabaseException;

/**
 * Sign-up, verification and password-recovery flows. Supabase owns the accounts and the codes; this class
 * creates each code with the admin API and sends it through Resend, so no email leaves through Supabase's SMTP.
 *
 * Answers that would reveal whether an address has an account (sign-up of an existing address, recovery or
 * resend for an unknown address) return the same result as success and send nothing.
 *
 * @phpstan-type Session array{access_token: string, refresh_token: string, expires_in: int}
 */
final class AuthService
{
    public const COOLDOWN_SECONDS = 60;

    public function __construct(
        private readonly SupabaseAuth $auth,
        private readonly ResendMailer $mailer,
        private readonly Throttle $throttle,
    ) {
    }

    /** Creates an unconfirmed account and emails its code. */
    public function signUp(string $email, string $password, string $fullName, string $accountType): void
    {
        try {
            $otp = $this->auth->generateOtp(
                'signup',
                $email,
                $password,
                ['full_name' => $fullName, 'signup_intent' => $accountType],
            );
        } catch (SupabaseException $e) {
            if ($e->isAlreadyRegistered()) {
                return;
            }
            if ($e->isWeakPassword()) {
                throw new AuthFailure('weak_password');
            }
            throw $this->upstream($e, 'sign-up');
        }

        $this->sendCode('signup', $email, $otp);
    }

    /**
     * Confirms the code from the sign-up email. Codes from resendSignUp are magic-link codes, so a client
     * error on the signup type is retried once with the magiclink type before the code is rejected.
     *
     * @return Session
     */
    public function verifySignUp(string $email, string $token): array
    {
        try {
            return $this->auth->verifyOtp('signup', $email, $token);
        } catch (SupabaseException $e) {
            if (!$e->isClientError()) {
                throw $this->upstream($e, 'verify');
            }
        }

        try {
            return $this->auth->verifyOtp('magiclink', $email, $token);
        } catch (SupabaseException $e) {
            if (!$e->isClientError()) {
                throw $this->upstream($e, 'verify');
            }

            throw new AuthFailure('invalid_code');
        }
    }

    /** Sends a fresh sign-up code. Unknown addresses get the same answer and no email. */
    public function resendSignUp(string $email): void
    {
        $this->cooldown('resend-signup', $email);

        try {
            $otp = $this->auth->generateOtp('magiclink', $email);
        } catch (SupabaseException $e) {
            if ($e->isNotFound()) {
                return;
            }
            throw $this->upstream($e, 'resend');
        }

        $this->sendCode('signup', $email, $otp);
    }

    /** Sends a password-reset code. Unknown addresses get the same answer and no email. */
    public function requestRecovery(string $email): void
    {
        $this->cooldown('recovery', $email);

        try {
            $otp = $this->auth->generateOtp('recovery', $email);
        } catch (SupabaseException $e) {
            if ($e->isNotFound()) {
                return;
            }
            throw $this->upstream($e, 'recovery');
        }

        $this->sendCode('recovery', $email, $otp);
    }

    /** @return Session */
    public function verifyRecovery(string $email, string $token): array
    {
        try {
            return $this->auth->verifyOtp('recovery', $email, $token);
        } catch (SupabaseException $e) {
            if (!$e->isClientError()) {
                throw $this->upstream($e, 'verify');
            }

            throw new AuthFailure('invalid_code');
        }
    }

    /**
     * Step 1 of an email change: one code goes to the current address and one to the new address.
     * Supabase does not send these; the codes come from the admin API and are emailed here.
     */
    public function requestEmailChange(string $currentEmail, string $newEmail): void
    {
        if ($currentEmail === $newEmail) {
            throw new AuthFailure('invalid_input');
        }
        $this->cooldown('email-change', $currentEmail);

        try {
            $currentOtp = $this->auth->generateOtp('email_change_current', $currentEmail, null, [], $newEmail);
            $newOtp = $this->auth->generateOtp('email_change_new', $currentEmail, null, [], $newEmail);
        } catch (SupabaseException $e) {
            if ($e->isAlreadyRegistered()) {
                throw new AuthFailure('email_taken');
            }
            throw $this->upstream($e, 'email-change');
        }

        $this->sendCode('email_change_current', $currentEmail, $currentOtp);
        $this->sendCode('email_change_new', $newEmail, $newOtp);
    }

    /**
     * Step 1 of 2 for an email change: checks the code sent to the current address. The check is kept by the
     * auth service for step 2, so a mistyped new code later does not use up this one. Under Secure Email
     * Change, Supabase returns HTTP 200 without session tokens for this first confirmation.
     */
    public function confirmCurrentEmail(string $currentEmail, string $currentCode): void
    {
        try {
            $this->auth->verifyEmailChangeFirstOtp($currentEmail, $currentCode);
        } catch (SupabaseException $e) {
            if (!$e->isClientError()) {
                throw $this->upstream($e, 'email-change-verify');
            }

            throw new AuthFailure('invalid_current_code');
        }
    }

    /**
     * Step 2 of 2: checks the code sent to the new address and completes the change.
     *
     * @return Session
     */
    public function confirmNewEmail(string $newEmail, string $newCode): array
    {
        return $this->verifyChangeCode($newEmail, $newCode, 'invalid_new_code');
    }

    /** @return Session */
    private function verifyChangeCode(string $address, string $code, string $failure): array
    {
        try {
            return $this->auth->verifyOtp('email_change', $address, $code);
        } catch (SupabaseException $e) {
            if (!$e->isClientError()) {
                throw $this->upstream($e, 'email-change-verify');
            }

            throw new AuthFailure($failure);
        }
    }

    private function cooldown(string $action, string $email): void
    {
        if (!$this->throttle->allow($action, $email, self::COOLDOWN_SECONDS)) {
            throw new AuthFailure('cooldown');
        }
    }

    private function sendCode(string $purpose, string $email, string $otp): void
    {
        $mail = Templates::code($purpose, $otp);
        try {
            $this->mailer->send($email, $mail['subject'], $mail['html'], $mail['text']);
        } catch (MailException | TransportException $e) {
            Log::warning('mail_send_failed', [
                'purpose' => $purpose,
                'status' => $e instanceof MailException ? $e->status : 0,
            ]);
            throw new AuthFailure('email_send_failed');
        }
    }

    private function upstream(SupabaseException $e, string $step): AuthFailure
    {
        Log::warning('supabase_request_failed', [
            'step' => $step,
            'status' => $e->status,
            'code' => $e->errorCode,
        ]);
        $rateLimited = $e->status === 429
            || in_array($e->errorCode, ['over_email_send_rate_limit', 'over_request_rate_limit'], true);

        return new AuthFailure($rateLimited ? 'rate_limited' : 'server');
    }
}
