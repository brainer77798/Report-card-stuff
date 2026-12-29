<?php

declare(strict_types=1);

namespace GradePilot\Backend\Supabase;

use GradePilot\Backend\Config;
use GradePilot\Backend\Http\HttpResponse;
use GradePilot\Backend\Http\HttpTransport;

/**
 * The two Supabase Auth endpoints this backend uses.
 *
 * Request and response shapes follow supabase-js auth-js 2.120.0:
 *  - POST {url}/admin/generate_link returns a flat object; `email_otp` is the six-digit code.
 *    Sends no email. Uses the secret key.
 *  - POST {url}/verify takes {type, email, token} and returns the session fields at the top level.
 *    Uses the publishable key.
 */
final class SupabaseAuth
{
    public function __construct(
        private readonly Config $config,
        private readonly HttpTransport $http,
    ) {
    }

    /**
     * Creates the one-time code for an email action without sending anything.
     *
     * @param array<string, mixed> $data
     */
    public function generateOtp(
        string $type,
        string $email,
        ?string $password = null,
        array $data = [],
        ?string $newEmail = null,
    ): string {
        $payload = ['type' => $type, 'email' => $email];
        if ($password !== null) {
            $payload['password'] = $password;
        }
        if ($data !== []) {
            $payload['data'] = $data;
        }
        if ($newEmail !== null) {
            $payload['new_email'] = $newEmail;
        }

        $response = $this->http->send('POST', $this->url('/admin/generate_link'), $this->adminHeaders(), $payload);
        if (!$response->ok()) {
            throw SupabaseException::fromResponse($response);
        }

        $otp = $response->body['email_otp'] ?? null;
        if (!is_string($otp) || preg_match('/^\d{4,10}$/', $otp) !== 1) {
            throw new SupabaseException(502, 'missing_email_otp');
        }

        return $otp;
    }

    /** @return array{access_token: string, refresh_token: string, expires_in: int} */
    public function verifyOtp(string $type, string $email, string $token): array
    {
        $response = $this->http->send(
            'POST',
            $this->url('/verify'),
            $this->publicHeaders(),
            ['type' => $type, 'email' => $email, 'token' => $token],
        );
        if (!$response->ok()) {
            throw SupabaseException::fromResponse($response);
        }

        $access = $response->body['access_token'] ?? null;
        $refresh = $response->body['refresh_token'] ?? null;
        if (!is_string($access) || $access === '' || !is_string($refresh) || $refresh === '') {
            throw new SupabaseException(502, 'missing_session');
        }
        $expires = $response->body['expires_in'] ?? 3600;

        return [
            'access_token' => $access,
            'refresh_token' => $refresh,
            'expires_in' => is_int($expires) ? $expires : 3600,
        ];
    }

    /**
     * Verifies the first of two email-change OTPs when Secure Email Change is enabled.
     * Supabase GoTrue accepts the first confirmation with HTTP 200 and no session tokens.
     */
    public function verifyEmailChangeFirstOtp(string $email, string $token): void
    {
        $response = $this->http->send(
            'POST',
            $this->url('/verify'),
            $this->publicHeaders(),
            ['type' => 'email_change', 'email' => $email, 'token' => $token],
        );
        if (!$response->ok()) {
            throw SupabaseException::fromResponse($response);
        }
    }

    private function url(string $path): string
    {
        return $this->config->supabaseUrl . '/auth/v1' . $path;
    }

    /** @return array<string, string> */
    private function adminHeaders(): array
    {
        return [
            'apikey' => $this->config->secretKey,
            'Authorization' => 'Bearer ' . $this->config->secretKey,
        ];
    }

    /** @return array<string, string> */
    private function publicHeaders(): array
    {
        return [
            'apikey' => $this->config->publishableKey,
            'Authorization' => 'Bearer ' . $this->config->publishableKey,
        ];
    }
}
