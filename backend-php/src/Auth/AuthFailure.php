<?php

declare(strict_types=1);

namespace GradePilot\Backend\Auth;

/**
 * A failure the HTTP layer can report safely. `kind` is one of a fixed list, and the Next.js app maps each kind
 * to a user-facing sentence, so no upstream text ever reaches a browser.
 */
final class AuthFailure extends \RuntimeException
{
    public function __construct(public readonly string $kind)
    {
        parent::__construct($kind);
    }

    public function httpStatus(): int
    {
        return match ($this->kind) {
            'invalid_input', 'invalid_code', 'weak_password', 'email_taken',
            'invalid_current_code', 'invalid_new_code' => 422,
            'rate_limited', 'cooldown' => 429,
            'email_send_failed', 'server' => 502,
            'network' => 503,
            default => 500,
        };
    }
}
