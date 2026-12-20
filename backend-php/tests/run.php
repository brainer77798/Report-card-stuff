<?php

declare(strict_types=1);

// Dependency-free test runner: php backend-php/tests/run.php
require dirname(__DIR__) . '/src/bootstrap.php';
require __DIR__ . '/Support/FakeTransport.php';
require __DIR__ . '/helpers.php';

// Throttle files for the tests live here and are removed when the run ends.
$GLOBALS['testStorage'] = dirname(__DIR__) . '/storage/test-' . getmypid();
register_shutdown_function(static function (): void {
    removeTree((string) $GLOBALS['testStorage']);
});

$cases = require __DIR__ . '/cases.php';
$passed = 0;
$failed = 0;
foreach ($cases as $name => $case) {
    try {
        $case();
        $passed++;
        echo 'PASS  ' . $name . PHP_EOL;
    } catch (Throwable $e) {
        $failed++;
        echo 'FAIL  ' . $name . PHP_EOL . '      ' . $e->getMessage() . PHP_EOL;
    }
}

echo PHP_EOL . $passed . ' passed, ' . $failed . ' failed' . PHP_EOL;
exit($failed === 0 ? 0 : 1);
