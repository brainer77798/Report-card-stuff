<?php

declare(strict_types=1);

namespace GradePilot\Backend;

/**
 * Server-only settings for the PHP backend. Values come from the project's .env.local (the same file Next.js
 * reads) or from real environment variables, which win. Secret values are never printed or logged.
 */
final class Config
{
    public const DEFAULT_MAIL_FROM = 'GradePilot <onboarding@resend.dev>';
    public const DEFAULT_RESEND_API_URL = 'https://api.resend.com/emails';

    /** Every name this backend reads. Next.js names are accepted as fallbacks for the public values. */
    private const KEYS = [
        'SUPABASE_URL',
        'NEXT_PUBLIC_SUPABASE_URL',
        'SUPABASE_PUBLISHABLE_KEY',
        'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
        'SUPABASE_SECRET_KEY',
        'RESEND_API_KEY',
        'RESEND_API_URL',
        'MAIL_FROM',
        'BACKEND_SHARED_SECRET',
    ];

    private function __construct(
        public readonly string $supabaseUrl,
        public readonly string $publishableKey,
        public readonly string $secretKey,
        public readonly string $resendApiKey,
        public readonly string $resendApiUrl,
        public readonly string $mailFrom,
        public readonly string $sharedSecret,
        public readonly string $storageDir,
    ) {
    }

    /** @param array<string, string> $values */
    public static function fromValues(array $values, string $storageDir): self
    {
        $url = rtrim(self::pick($values, ['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL']), '/');
        $publishable = self::pick($values, ['SUPABASE_PUBLISHABLE_KEY', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY']);
        $secret = self::pick($values, ['SUPABASE_SECRET_KEY']);
        $resend = self::pick($values, ['RESEND_API_KEY']);
        $shared = self::pick($values, ['BACKEND_SHARED_SECRET']);
        $from = self::pick($values, ['MAIL_FROM']);

        $missing = [];
        if ($url === '') {
            $missing[] = 'SUPABASE_URL';
        }
        if ($publishable === '') {
            $missing[] = 'SUPABASE_PUBLISHABLE_KEY';
        }
        if ($secret === '') {
            $missing[] = 'SUPABASE_SECRET_KEY';
        }
        if ($resend === '') {
            $missing[] = 'RESEND_API_KEY';
        }
        if ($shared === '') {
            $missing[] = 'BACKEND_SHARED_SECRET';
        }
        if ($missing !== []) {
            // Names only. The values never appear in an error message.
            throw new ConfigException('Missing settings: ' . implode(', ', $missing) . '.');
        }
        if (!self::isAllowedUrl($url)) {
            throw new ConfigException('SUPABASE_URL must use https (http is allowed only for localhost).');
        }
        if (strlen($shared) < 32) {
            throw new ConfigException('BACKEND_SHARED_SECRET must be at least 32 characters.');
        }
        $resendUrl = self::pick($values, ['RESEND_API_URL']);
        $resendUrl = $resendUrl !== '' ? $resendUrl : self::DEFAULT_RESEND_API_URL;
        if (!self::isAllowedUrl($resendUrl)) {
            throw new ConfigException('RESEND_API_URL must be https (http is allowed only for localhost).');
        }

        return new self(
            $url,
            $publishable,
            $secret,
            $resend,
            $resendUrl,
            $from !== '' ? $from : self::DEFAULT_MAIL_FROM,
            $shared,
            $storageDir,
        );
    }

    /** Reads .env.local (or GRADEPILOT_ENV_FILE) and overlays real environment variables. */
    public static function load(?string $envFile = null): self
    {
        $root = dirname(__DIR__, 2);
        $file = $envFile ?? (getenv('GRADEPILOT_ENV_FILE') ?: $root . '/.env.local');
        $values = [];
        if (is_file($file) && is_readable($file)) {
            $values = self::parseEnv((string) file_get_contents($file));
        }
        foreach (self::KEYS as $key) {
            $fromProcess = getenv($key);
            if (is_string($fromProcess) && $fromProcess !== '') {
                $values[$key] = $fromProcess;
            }
        }
        $storage = getenv('BACKEND_STORAGE_DIR');
        $storageDir = is_string($storage) && $storage !== '' ? $storage : dirname(__DIR__) . '/storage';

        return self::fromValues($values, $storageDir);
    }

    /**
     * Parses KEY=VALUE lines. Blank lines and lines starting with # are skipped, an optional "export " prefix
     * is allowed, and one pair of matching quotes around a value is removed.
     *
     * @return array<string, string>
     */
    public static function parseEnv(string $contents): array
    {
        $values = [];
        foreach (preg_split('/\r\n|\r|\n/', $contents) ?: [] as $line) {
            $line = trim($line);
            if ($line === '' || $line[0] === '#') {
                continue;
            }
            if (str_starts_with($line, 'export ')) {
                $line = ltrim(substr($line, 7));
            }
            $eq = strpos($line, '=');
            if ($eq === false) {
                continue;
            }
            $key = trim(substr($line, 0, $eq));
            $value = trim(substr($line, $eq + 1));
            $length = strlen($value);
            if ($length >= 2 && ($value[0] === '"' || $value[0] === "'") && $value[$length - 1] === $value[0]) {
                $value = substr($value, 1, -1);
            }
            if ($key !== '') {
                $values[$key] = $value;
            }
        }

        return $values;
    }

    /** @param array<string, string> $values @param list<string> $names */
    private static function pick(array $values, array $names): string
    {
        foreach ($names as $name) {
            $value = trim((string) ($values[$name] ?? ''));
            if ($value !== '') {
                return $value;
            }
        }

        return '';
    }

    private static function isAllowedUrl(string $url): bool
    {
        $parts = parse_url($url);
        if (!is_array($parts) || !isset($parts['scheme'], $parts['host'])) {
            return false;
        }
        if ($parts['scheme'] === 'https') {
            return true;
        }

        return $parts['scheme'] === 'http' && in_array($parts['host'], ['localhost', '127.0.0.1', '[::1]'], true);
    }
}
