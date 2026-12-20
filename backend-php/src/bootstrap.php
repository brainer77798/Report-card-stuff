<?php

declare(strict_types=1);

// Minimal PSR-4 style autoloader for the GradePilot\Backend namespace. No Composer dependency.
spl_autoload_register(static function (string $class): void {
    $prefix = 'GradePilot\\Backend\\';
    if (!str_starts_with($class, $prefix)) {
        return;
    }
    $file = __DIR__ . '/' . str_replace('\\', '/', substr($class, strlen($prefix))) . '.php';
    if (is_file($file)) {
        require $file;
    }
});
