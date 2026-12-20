<?php

declare(strict_types=1);

namespace GradePilot\Backend\Supabase;

use GradePilot\Backend\Http\HttpResponse;

/**
 * A Supabase Auth call that did not succeed. The upstream message is deliberately not stored or shown:
 * only the HTTP status and the machine-readable error code are kept.
 */
final class SupabaseException extends \RuntimeException
{
    public function __construct(
        public readonly int $status,
        public readonly string $errorCode,
    ) {
        parent::__construct(
            'Supabase Auth request failed (HTTP ' . $status . ($errorCode !== '' ? ', ' . $errorCode : '') . ').',
        );
    }

    public static function fromResponse(HttpResponse $response): self
    {
        $code = '';
        foreach (['error_code', 'code'] as $key) {
            $value = $response->body[$key] ?? null;
            if (is_string($value) && $value !== '') {
                $code = $value;
                break;
            }
        }

        return new self($response->status, $code);
    }

    public function isAlreadyRegistered(): bool
    {
        return in_array($this->errorCode, ['user_already_exists', 'email_exists'], true);
    }

    public function isWeakPassword(): bool
    {
        return $this->errorCode === 'weak_password';
    }

    public function isNotFound(): bool
    {
        return $this->status === 404 || $this->errorCode === 'user_not_found';
    }

    /** A 4xx answer means Supabase rejected the request (for example a wrong or expired code), not that it failed. */
    public function isClientError(): bool
    {
        return $this->status >= 400 && $this->status < 500;
    }
}
