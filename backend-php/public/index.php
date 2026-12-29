<?php

declare(strict_types=1);

require dirname(__DIR__) . '/src/bootstrap.php';

use GradePilot\Backend\App;
use GradePilot\Backend\Config;
use GradePilot\Backend\ConfigException;
use GradePilot\Backend\Http\CurlTransport;
use GradePilot\Backend\Support\Log;

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

$path = parse_url((string) ($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH);
$path = is_string($path) && $path !== '' ? $path : '/';
$normalizedPath = $path === '/' ? '/' : rtrim($path, '/');
$method = (string) ($_SERVER['REQUEST_METHOD'] ?? 'GET');

$headers = [];
foreach ($_SERVER as $key => $value) {
    if (is_string($key) && str_starts_with($key, 'HTTP_')) {
        $headers[strtolower(str_replace('_', '-', substr($key, 5)))] = (string) $value;
    }
}

// Read one byte past the limit so App can reject oversized bodies.
$rawBody = (string) file_get_contents('php://input', false, null, 0, App::MAX_BODY_BYTES + 1);

try {
    $config = Config::load();
} catch (ConfigException $e) {
    if ($normalizedPath === '/health') {
        http_response_code(200);
        echo json_encode(['status' => 'ok', 'configured' => false], JSON_THROW_ON_ERROR);
        exit;
    }
    // The reason names missing settings only. It never includes a value.
    Log::warning('config_invalid', ['reason' => $e->getMessage()]);
    http_response_code(500);
    echo json_encode(['error' => 'server'], JSON_THROW_ON_ERROR);
    exit;
}

[$status, $body] = App::build($config, new CurlTransport())->handle($method, $path, $headers, $rawBody);
http_response_code($status);
echo json_encode($body, JSON_THROW_ON_ERROR);
