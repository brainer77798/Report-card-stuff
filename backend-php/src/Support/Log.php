<?php

declare(strict_types=1);

namespace GradePilot\Backend\Support;

final class Log
{
    /**
     * Writes one line to the PHP error log. Callers pass only event names, HTTP statuses and error codes.
     * Never pass emails, passwords, tokens, codes or keys here.
     *
     * @param array<string, scalar|null> $context
     */
    public static function warning(string $event, array $context = []): void
    {
        $suffix = $context === [] ? '' : ' ' . json_encode($context, JSON_THROW_ON_ERROR);
        error_log('[gradepilot-backend] ' . $event . $suffix);
    }
}
