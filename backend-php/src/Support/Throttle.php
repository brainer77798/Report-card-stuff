<?php

declare(strict_types=1);

namespace GradePilot\Backend\Support;

/**
 * File-based cooldown. Each action and address gets one small file named by a SHA-256 hash, so no email
 * address is stored in plain text. The file holds only the Unix time of the last allowed attempt.
 */
final class Throttle
{
    /** @var \Closure(): int */
    private readonly \Closure $clock;

    /** @param (\Closure(): int)|null $clock */
    public function __construct(
        private readonly string $dir,
        ?\Closure $clock = null,
    ) {
        $this->clock = $clock ?? static fn (): int => time();
    }

    /** Returns true and records the attempt, unless the same action for the same key ran within the window. */
    public function allow(string $action, string $key, int $windowSeconds): bool
    {
        if (!is_dir($this->dir) && !mkdir($this->dir, 0700, true) && !is_dir($this->dir)) {
            throw new \RuntimeException('Throttle storage cannot be created.');
        }
        $file = $this->dir . '/' . hash('sha256', $action . '|' . $key) . '.ts';
        $handle = fopen($file, 'c+');
        if ($handle === false) {
            throw new \RuntimeException('Throttle storage cannot be opened.');
        }

        try {
            flock($handle, LOCK_EX);
            $now = ($this->clock)();
            $last = (int) trim((string) stream_get_contents($handle));
            if ($last > 0 && $now - $last < $windowSeconds) {
                return false;
            }
            ftruncate($handle, 0);
            rewind($handle);
            fwrite($handle, (string) $now);

            return true;
        } finally {
            flock($handle, LOCK_UN);
            fclose($handle);
        }
    }
}
