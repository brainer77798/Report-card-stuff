<?php

declare(strict_types=1);

use GradePilot\Backend\App;
use GradePilot\Backend\Auth\AuthFailure;
use GradePilot\Backend\Auth\AuthService;
use GradePilot\Backend\Config;
use GradePilot\Backend\Http\HttpResponse;
use GradePilot\Backend\Mail\ResendMailer;
use GradePilot\Backend\Support\Throttle;
use GradePilot\Backend\Supabase\SupabaseAuth;
use GradePilot\Backend\Tests\FakeTransport;

function expect(bool $condition, string $message): void
{
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

function expectSame(mixed $expected, mixed $actual, string $message): void
{
    if ($expected !== $actual) {
        throw new RuntimeException(
            $message . ' (expected ' . var_export($expected, true) . ', got ' . var_export($actual, true) . ')',
        );
    }
}

/** @return Throwable the exception that was thrown */
function expectThrows(string $class, callable $fn, string $message): Throwable
{
    try {
        $fn();
    } catch (Throwable $e) {
        if ($e instanceof $class) {
            return $e;
        }
        throw new RuntimeException($message . ' (threw ' . $e::class . ': ' . $e->getMessage() . ')', 0, $e);
    }
    throw new RuntimeException($message . ' (nothing was thrown)');
}

function expectKind(string $kind, callable $fn, string $message): void
{
    $e = expectThrows(AuthFailure::class, $fn, $message);
    expectSame($kind, $e instanceof AuthFailure ? $e->kind : null, $message . ' kind');
}

function testStorage(): string
{
    return (string) $GLOBALS['testStorage'];
}

/** @param array<string, string> $overrides */
function testValues(array $overrides = []): array
{
    return array_merge([
        'SUPABASE_URL' => 'https://project.example.supabase.co',
        'SUPABASE_PUBLISHABLE_KEY' => 'test-publishable',
        'SUPABASE_SECRET_KEY' => 'test-secret',
        'RESEND_API_KEY' => 'test-resend',
        'BACKEND_SHARED_SECRET' => str_repeat('s', 40),
    ], $overrides);
}

/** @param array<string, string> $overrides */
function testConfig(array $overrides = []): Config
{
    return Config::fromValues(testValues($overrides), testStorage());
}

function testService(FakeTransport $http): AuthService
{
    $config = testConfig();

    return new AuthService(
        new SupabaseAuth($config, $http),
        new ResendMailer($config, $http),
        new Throttle(testStorage()),
    );
}

function testApp(FakeTransport $http): App
{
    return App::build(testConfig(), $http);
}

function otpResponse(string $code): HttpResponse
{
    // Flat shape returned by POST /admin/generate_link (auth-js _generateLinkResponse).
    return new HttpResponse(200, ['email_otp' => $code, 'id' => 'user-1', 'email' => 'owner@example.test']);
}

function sentResponse(): HttpResponse
{
    return new HttpResponse(200, ['id' => 'email-1']);
}

function sessionResponse(): HttpResponse
{
    return new HttpResponse(200, [
        'access_token' => 'access-abc',
        'refresh_token' => 'refresh-xyz',
        'expires_in' => 3600,
        'token_type' => 'bearer',
        'user' => ['id' => 'user-1'],
    ]);
}

function errorResponse(int $status, string $errorCode): HttpResponse
{
    return new HttpResponse($status, ['error_code' => $errorCode, 'msg' => 'detail']);
}

function uniqueEmail(string $tag): string
{
    return $tag . '-' . bin2hex(random_bytes(4)) . '@example.test';
}

function removeTree(string $dir): void
{
    if (!is_dir($dir)) {
        return;
    }
    foreach (scandir($dir) ?: [] as $entry) {
        if ($entry === '.' || $entry === '..') {
            continue;
        }
        $path = $dir . '/' . $entry;
        is_dir($path) ? removeTree($path) : unlink($path);
    }
    rmdir($dir);
}
