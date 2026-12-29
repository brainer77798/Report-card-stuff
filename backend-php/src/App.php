<?php

declare(strict_types=1);

namespace GradePilot\Backend;

use GradePilot\Backend\Auth\AuthFailure;
use GradePilot\Backend\Auth\AuthService;
use GradePilot\Backend\Http\HttpTransport;
use GradePilot\Backend\Http\TransportException;
use GradePilot\Backend\Mail\ResendMailer;
use GradePilot\Backend\Support\Log;
use GradePilot\Backend\Support\Throttle;
use GradePilot\Backend\Support\Validator;
use GradePilot\Backend\Supabase\SupabaseAuth;

/**
 * Routes HTTP requests to the auth flows. It returns [status, body] and does no I/O of its own, so the tests
 * can drive it with a fake transport.
 */
final class App
{
    public const MAX_BODY_BYTES = 8192;

    /** @var array<string, string> path => handler method */
    private const ROUTES = [
        '/v1/auth/sign-up' => 'signUp',
        '/v1/auth/sign-up/verify' => 'verifySignUp',
        '/v1/auth/sign-up/resend' => 'resendSignUp',
        '/v1/auth/recovery' => 'requestRecovery',
        '/v1/auth/recovery/verify' => 'verifyRecovery',
        '/v1/auth/email-change/request' => 'requestEmailChange',
        '/v1/auth/email-change/confirm-current' => 'confirmCurrentEmail',
        '/v1/auth/email-change/confirm-new' => 'confirmNewEmail',
    ];

    public function __construct(
        private readonly Config $config,
        private readonly AuthService $auth,
    ) {
    }

    public static function build(Config $config, HttpTransport $http): self
    {
        $auth = new AuthService(
            new SupabaseAuth($config, $http),
            new ResendMailer($config, $http),
            new Throttle($config->storageDir),
        );

        return new self($config, $auth);
    }

    /**
     * @param array<string, string> $headers lower-case header names
     * @return array{0: int, 1: array<string, mixed>}
     */
    public function handle(string $method, string $path, array $headers, string $rawBody): array
    {
        $path = $path === '/' ? '/' : rtrim($path, '/');

        if ($path === '/health') {
            return $method === 'GET'
                ? [200, ['status' => 'ok', 'configured' => true]]
                : [405, ['error' => 'method_not_allowed']];
        }
        if (!isset(self::ROUTES[$path])) {
            return [404, ['error' => 'not_found']];
        }
        if ($method !== 'POST') {
            return [405, ['error' => 'method_not_allowed']];
        }
        if (!self::sharedSecretMatches($headers['x-backend-key'] ?? '', $this->config->sharedSecret)) {
            return [401, ['error' => 'unauthorized']];
        }
        if (strlen($rawBody) > self::MAX_BODY_BYTES) {
            return [413, ['error' => 'payload_too_large']];
        }

        try {
            $input = json_decode($rawBody, true, 8, JSON_THROW_ON_ERROR);
            if (!is_array($input)) {
                throw new AuthFailure('invalid_input');
            }

            return match (self::ROUTES[$path]) {
                'signUp' => $this->signUp($input),
                'verifySignUp' => $this->verifySignUp($input),
                'resendSignUp' => $this->resendSignUp($input),
                'requestRecovery' => $this->requestRecovery($input),
                'verifyRecovery' => $this->verifyRecovery($input),
                'requestEmailChange' => $this->requestEmailChange($input),
                'confirmCurrentEmail' => $this->confirmCurrentEmail($input),
                'confirmNewEmail' => $this->confirmNewEmail($input),
            };
        } catch (AuthFailure $failure) {
            return [$failure->httpStatus(), ['error' => $failure->kind]];
        } catch (TransportException) {
            Log::warning('upstream_unreachable');

            return [503, ['error' => 'network']];
        } catch (\JsonException) {
            return [422, ['error' => 'invalid_input']];
        } catch (\Throwable $e) {
            Log::warning('unhandled_error', ['type' => $e::class]);

            return [500, ['error' => 'internal']];
        }
    }

    /** @param array<mixed> $input @return array{0: int, 1: array<string, mixed>} */
    private function signUp(array $input): array
    {
        $this->auth->signUp(
            Validator::email($input['email'] ?? null),
            Validator::password($input['password'] ?? null),
            Validator::fullName($input['fullName'] ?? null),
            Validator::accountType($input['accountType'] ?? null),
        );

        return [202, ['ok' => true]];
    }

    /** @param array<mixed> $input @return array{0: int, 1: array<string, mixed>} */
    private function verifySignUp(array $input): array
    {
        $session = $this->auth->verifySignUp(
            Validator::email($input['email'] ?? null),
            Validator::token($input['token'] ?? null),
        );

        return [200, ['ok' => true, 'session' => $session]];
    }

    /** @param array<mixed> $input @return array{0: int, 1: array<string, mixed>} */
    private function resendSignUp(array $input): array
    {
        $this->auth->resendSignUp(Validator::email($input['email'] ?? null));

        return [202, ['ok' => true]];
    }

    /** @param array<mixed> $input @return array{0: int, 1: array<string, mixed>} */
    private function requestRecovery(array $input): array
    {
        $this->auth->requestRecovery(Validator::email($input['email'] ?? null));

        return [202, ['ok' => true]];
    }

    /** @param array<mixed> $input @return array{0: int, 1: array<string, mixed>} */
    private function verifyRecovery(array $input): array
    {
        $session = $this->auth->verifyRecovery(
            Validator::email($input['email'] ?? null),
            Validator::token($input['token'] ?? null),
        );

        return [200, ['ok' => true, 'session' => $session]];
    }

    /** @param array<mixed> $input @return array{0: int, 1: array<string, mixed>} */
    private function requestEmailChange(array $input): array
    {
        $this->auth->requestEmailChange(
            Validator::email($input['currentEmail'] ?? null),
            Validator::email($input['newEmail'] ?? null),
        );

        return [202, ['ok' => true]];
    }

    /** @param array<mixed> $input @return array{0: int, 1: array<string, mixed>} */
    private function confirmCurrentEmail(array $input): array
    {
        $this->auth->confirmCurrentEmail(
            Validator::email($input['currentEmail'] ?? null),
            Validator::token($input['currentCode'] ?? null),
        );

        return [200, ['ok' => true]];
    }

    /** @param array<mixed> $input @return array{0: int, 1: array<string, mixed>} */
    private function confirmNewEmail(array $input): array
    {
        $session = $this->auth->confirmNewEmail(
            Validator::email($input['newEmail'] ?? null),
            Validator::token($input['newCode'] ?? null),
        );

        return [200, ['ok' => true, 'session' => $session]];
    }

    private static function sharedSecretMatches(string $provided, string $expected): bool
    {
        return $expected !== '' && hash_equals($expected, $provided);
    }
}
