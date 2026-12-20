<?php

declare(strict_types=1);

namespace GradePilot\Backend\Http;

final class HttpResponse
{
    /** @param array<string, mixed> $body */
    public function __construct(
        public readonly int $status,
        public readonly array $body,
    ) {
    }

    public function ok(): bool
    {
        return $this->status >= 200 && $this->status < 300;
    }
}
