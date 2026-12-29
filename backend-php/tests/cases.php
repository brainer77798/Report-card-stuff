<?php

declare(strict_types=1);

use GradePilot\Backend\Auth\AuthFailure;
use GradePilot\Backend\Config;
use GradePilot\Backend\ConfigException;
use GradePilot\Backend\Http\HttpResponse;
use GradePilot\Backend\Http\TransportException;
use GradePilot\Backend\Mail\Templates;
use GradePilot\Backend\Support\Throttle;
use GradePilot\Backend\Support\Validator;
use GradePilot\Backend\Tests\FakeTransport;

/** @return array<string, callable(): void> */
return [
    'config: missing setting names are reported but never their values' => function (): void {
        $e = expectThrows(
            ConfigException::class,
            static fn () => Config::fromValues(['SUPABASE_URL' => 'https://project.example.supabase.co'], testStorage()),
            'missing settings must throw',
        );
        expect(str_contains($e->getMessage(), 'SUPABASE_SECRET_KEY'), 'message names the missing key');
        expect(!str_contains($e->getMessage(), 'project.example'), 'message does not echo a value');
    },

    'config: plain http is refused for a remote host' => function (): void {
        expectThrows(
            ConfigException::class,
            static fn () => testConfig(['SUPABASE_URL' => 'http://project.example.supabase.co']),
            'http to a remote host must be refused',
        );
    },

    'config: plain http is allowed for localhost only' => function (): void {
        $config = testConfig(['SUPABASE_URL' => 'http://127.0.0.1:54321/']);
        expectSame('http://127.0.0.1:54321', $config->supabaseUrl, 'trailing slash is trimmed');
    },

    'config: the Resend endpoint defaults to Resend and may be a localhost test server' => function (): void {
        expectSame(
            Config::DEFAULT_RESEND_API_URL,
            testConfig()->resendApiUrl,
            'default Resend endpoint',
        );
        expectSame(
            'http://127.0.0.1:9001/emails',
            testConfig(['RESEND_API_URL' => 'http://127.0.0.1:9001/emails'])->resendApiUrl,
            'localhost override',
        );
        expectThrows(
            ConfigException::class,
            static fn () => testConfig(['RESEND_API_URL' => 'http://api.example.test/emails']),
            'remote plain http must be refused',
        );
    },

    'config: a short shared secret is refused' => function (): void {
        expectThrows(
            ConfigException::class,
            static fn () => testConfig(['BACKEND_SHARED_SECRET' => 'short']),
            'short shared secret must be refused',
        );
    },

    'config: reads the Next.js public names and defaults the sender' => function (): void {
        $config = Config::fromValues([
            'NEXT_PUBLIC_SUPABASE_URL' => 'https://p.example.supabase.co',
            'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY' => 'pk-test',
            'SUPABASE_SECRET_KEY' => 'sk-test',
            'RESEND_API_KEY' => 're-test',
            'BACKEND_SHARED_SECRET' => str_repeat('x', 32),
        ], testStorage());
        expectSame('https://p.example.supabase.co', $config->supabaseUrl, 'public URL fallback');
        expectSame('pk-test', $config->publishableKey, 'publishable key fallback');
        expectSame(Config::DEFAULT_MAIL_FROM, $config->mailFrom, 'default sender');
    },

    'config: env file parser handles comments, export, quotes and bare lines' => function (): void {
        $parsed = Config::parseEnv("# comment\nexport ALPHA=\"x y\"\nBETA='z'\nGAMMA=plain\n\nnot a pair\nDELTA=\n");
        expectSame(
            ['ALPHA' => 'x y', 'BETA' => 'z', 'GAMMA' => 'plain', 'DELTA' => ''],
            $parsed,
            'parsed values',
        );
    },

    'validator: email is trimmed and lower-cased' => function (): void {
        expectSame('ana@example.test', Validator::email('  Ana@Example.TEST '), 'normalised email');
    },

    'validator: malformed input is refused as invalid_input' => function (): void {
        expectKind('invalid_input', static fn () => Validator::email('not-an-email'), 'email');
        expectKind('invalid_input', static fn () => Validator::password('short'), 'password');
        expectKind('invalid_input', static fn () => Validator::token('12345'), 'six digits');
        expectKind('invalid_input', static fn () => Validator::accountType('admin'), 'account type');
        expectKind('invalid_input', static fn () => Validator::fullName('A'), 'name');
    },

    'templates: the code appears once and the purpose sets the subject' => function (): void {
        $mail = Templates::code('signup', '123456');
        expectSame('Your GradePilot verification code', $mail['subject'], 'signup subject');
        expect(str_contains($mail['html'], '123456'), 'html carries the code');
        expect(str_contains($mail['text'], 'Your code: 123456'), 'text carries the code');
        expectSame(
            'Your GradePilot password reset code',
            Templates::code('recovery', '000111')['subject'],
            'recovery subject',
        );
        expectThrows(
            InvalidArgumentException::class,
            static fn () => Templates::code('unknown', '123456'),
            'unknown purpose must be refused',
        );
    },

    'throttle: blocks inside the window and allows again after it' => function (): void {
        $now = 1000;
        $throttle = new Throttle(testStorage() . '/throttle-test', static function () use (&$now): int {
            return $now;
        });
        $key = uniqueEmail('throttle');
        expect($throttle->allow('resend', $key, 60), 'first attempt is allowed');
        $now = 1030;
        expect(!$throttle->allow('resend', $key, 60), 'attempt inside the window is blocked');
        $now = 1061;
        expect($throttle->allow('resend', $key, 60), 'attempt after the window is allowed');
    },

    'sign-up: creates the account through the admin API and emails the code via Resend' => function (): void {
        $http = new FakeTransport();
        $http->queue(otpResponse('482917'));
        $http->queue(sentResponse());
        $email = uniqueEmail('signup');

        testService($http)->signUp($email, 'correct-Horse-9', 'Ana Cruz', 'teacher');

        expectSame(2, count($http->requests), 'one admin call and one email');
        $admin = $http->requests[0];
        expectSame(
            'https://project.example.supabase.co/auth/v1/admin/generate_link',
            $admin['url'],
            'admin endpoint',
        );
        expectSame('signup', $admin['json']['type'] ?? null, 'signup type');
        expectSame('test-secret', $admin['headers']['apikey'] ?? null, 'admin calls use the secret key');
        expectSame('Ana Cruz', $admin['json']['data']['full_name'] ?? null, 'full name is stored as metadata');

        $mail = $http->requests[1];
        expectSame('https://api.resend.com/emails', $mail['url'], 'email goes through Resend');
        expectSame('Bearer test-resend', $mail['headers']['Authorization'] ?? null, 'Resend key in header');
        expectSame([$email], $mail['json']['to'] ?? null, 'recipient');
        expect(str_contains((string) ($mail['json']['html'] ?? ''), '482917'), 'code is in the email');
        expect(
            !str_contains((string) json_encode($mail['json']), 'correct-Horse-9'),
            'password never reaches the email provider',
        );
    },

    'sign-up: an existing account gets the same answer and no email' => function (): void {
        $http = new FakeTransport();
        $http->queue(errorResponse(422, 'user_already_exists'));

        testService($http)->signUp(uniqueEmail('existing'), 'correct-Horse-9', 'Ana Cruz', 'student');

        expectSame(1, count($http->requests), 'no email is sent for an existing account');
    },

    'sign-up: a weak password from Supabase is reported as weak_password' => function (): void {
        $http = new FakeTransport();
        $http->queue(errorResponse(422, 'weak_password'));
        expectKind(
            'weak_password',
            static fn () => testService($http)->signUp(uniqueEmail('weak'), 'correct-Horse-9', 'Ana Cruz', 'teacher'),
            'weak password',
        );
    },

    'sign-up: a refused email is reported as email_send_failed' => function (): void {
        $http = new FakeTransport();
        $http->queue(otpResponse('482917'));
        $http->queue(new HttpResponse(403, ['name' => 'validation_error']));
        expectKind(
            'email_send_failed',
            static fn () => testService($http)->signUp(uniqueEmail('refused'), 'correct-Horse-9', 'Ana Cruz', 'teacher'),
            'refused email',
        );
    },

    'sign-up: a Supabase server error is reported as server' => function (): void {
        $http = new FakeTransport();
        $http->queue(new HttpResponse(500, ['msg' => 'internal detail']));
        expectKind(
            'server',
            static fn () => testService($http)->signUp(uniqueEmail('down'), 'correct-Horse-9', 'Ana Cruz', 'teacher'),
            'server error',
        );
    },

    'verify: returns the session for a sign-up code' => function (): void {
        $http = new FakeTransport();
        $http->queue(sessionResponse());

        $session = testService($http)->verifySignUp(uniqueEmail('verify'), '482917');

        expectSame('access-abc', $session['access_token'], 'access token');
        expectSame('refresh-xyz', $session['refresh_token'], 'refresh token');
        expectSame(
            'https://project.example.supabase.co/auth/v1/verify',
            $http->requests[0]['url'],
            'verify endpoint',
        );
        expectSame('signup', $http->requests[0]['json']['type'] ?? null, 'signup type first');
        expectSame('test-publishable', $http->requests[0]['headers']['apikey'] ?? null, 'public key for verify');
    },

    'verify: a resend code is accepted after the signup type is rejected' => function (): void {
        $http = new FakeTransport();
        $http->queue(errorResponse(403, 'otp_expired'));
        $http->queue(sessionResponse());

        $session = testService($http)->verifySignUp(uniqueEmail('resend-code'), '482917');

        expectSame('access-abc', $session['access_token'], 'session from the magiclink attempt');
        expectSame('signup', $http->requests[0]['json']['type'] ?? null, 'first try is signup');
        expectSame('magiclink', $http->requests[1]['json']['type'] ?? null, 'second try is magiclink');
    },

    'verify: a wrong code is invalid_code after both types are rejected' => function (): void {
        $http = new FakeTransport();
        $http->queue(errorResponse(403, 'otp_expired'));
        $http->queue(errorResponse(403, 'otp_expired'));
        expectKind(
            'invalid_code',
            static fn () => testService($http)->verifySignUp(uniqueEmail('wrong'), '000000'),
            'wrong code',
        );
        expectSame(2, count($http->requests), 'both types were tried');
    },

    'verify: a Supabase server error is not retried with the other type' => function (): void {
        $http = new FakeTransport();
        $http->queue(new HttpResponse(500, ['msg' => 'boom']));
        expectKind(
            'server',
            static fn () => testService($http)->verifySignUp(uniqueEmail('boom'), '000000'),
            'server error on verify',
        );
        expectSame(1, count($http->requests), 'only one call was made');
    },

    'resend: sends a fresh code and enforces the cooldown' => function (): void {
        $http = new FakeTransport();
        $http->queue(otpResponse('111222'));
        $http->queue(sentResponse());
        $service = testService($http);
        $email = uniqueEmail('resend');

        $service->resendSignUp($email);
        expectSame('magiclink', $http->requests[0]['json']['type'] ?? null, 'resend uses the magiclink type');
        expectKind('cooldown', static fn () => $service->resendSignUp($email), 'second resend inside cooldown');
        expectSame(2, count($http->requests), 'the blocked resend made no call');
    },

    'resend: an unknown address gets no email and no error' => function (): void {
        $http = new FakeTransport();
        $http->queue(errorResponse(404, 'user_not_found'));

        testService($http)->resendSignUp(uniqueEmail('unknown'));

        expectSame(1, count($http->requests), 'no email for an unknown address');
    },

    'recovery: sends a password reset code' => function (): void {
        $http = new FakeTransport();
        $http->queue(otpResponse('333444'));
        $http->queue(sentResponse());

        testService($http)->requestRecovery(uniqueEmail('recovery'));

        expectSame('recovery', $http->requests[0]['json']['type'] ?? null, 'recovery type');
        expectSame(
            'Your GradePilot password reset code',
            $http->requests[1]['json']['subject'] ?? null,
            'reset subject',
        );
    },

    'recovery: an unknown address gets no email and no error' => function (): void {
        $http = new FakeTransport();
        $http->queue(errorResponse(404, 'user_not_found'));

        testService($http)->requestRecovery(uniqueEmail('recovery-unknown'));

        expectSame(1, count($http->requests), 'no email for an unknown address');
    },

    'recovery verify: returns the session for a reset code' => function (): void {
        $http = new FakeTransport();
        $http->queue(sessionResponse());

        $session = testService($http)->verifyRecovery(uniqueEmail('recovery-verify'), '333444');

        expectSame('access-abc', $session['access_token'], 'access token');
        expectSame('recovery', $http->requests[0]['json']['type'] ?? null, 'recovery type on verify');
    },

    'http: health answers without a key' => function (): void {
        [$status, $body] = testApp(new FakeTransport())->handle('GET', '/health', [], '');
        expectSame(200, $status, 'health status');
        expectSame('ok', $body['status'] ?? null, 'health body');
        expectSame(true, $body['configured'] ?? null, 'configured flag');
    },

    'http: a request without the shared secret is unauthorized' => function (): void {
        [$status] = testApp(new FakeTransport())->handle(
            'POST',
            '/v1/auth/sign-up',
            [],
            '{"email":"a@example.test"}',
        );
        expectSame(401, $status, 'missing key');
    },

    'http: a wrong shared secret is unauthorized' => function (): void {
        [$status] = testApp(new FakeTransport())->handle(
            'POST',
            '/v1/auth/sign-up',
            ['x-backend-key' => 'wrong'],
            '{}',
        );
        expectSame(401, $status, 'wrong key');
    },

    'http: wrong method and unknown paths are refused' => function (): void {
        $app = testApp(new FakeTransport());
        $headers = ['x-backend-key' => str_repeat('s', 40)];
        expectSame(405, $app->handle('GET', '/v1/auth/sign-up', $headers, '')[0], 'GET is not allowed');
        expectSame(404, $app->handle('POST', '/v1/nothing', $headers, '{}')[0], 'unknown path');
    },

    'http: an oversized body is refused before it is parsed' => function (): void {
        [$status] = testApp(new FakeTransport())->handle(
            'POST',
            '/v1/auth/sign-up',
            ['x-backend-key' => str_repeat('s', 40)],
            str_repeat('a', 9000),
        );
        expectSame(413, $status, 'payload too large');
    },

    'http: invalid JSON is invalid_input' => function (): void {
        [$status, $body] = testApp(new FakeTransport())->handle(
            'POST',
            '/v1/auth/sign-up',
            ['x-backend-key' => str_repeat('s', 40)],
            '{',
        );
        expectSame(422, $status, 'invalid JSON status');
        expectSame('invalid_input', $body['error'] ?? null, 'invalid JSON error');
    },

    'http: a valid sign-up returns 202 and does not echo the password' => function (): void {
        $http = new FakeTransport();
        $http->queue(otpResponse('555666'));
        $http->queue(sentResponse());
        $body = json_encode([
            'email' => uniqueEmail('http-signup'),
            'password' => 'correct-Horse-9',
            'fullName' => 'Ana Cruz',
            'accountType' => 'teacher',
        ], JSON_THROW_ON_ERROR);

        [$status, $response] = testApp($http)->handle(
            'POST',
            '/v1/auth/sign-up',
            ['x-backend-key' => str_repeat('s', 40)],
            $body,
        );

        expectSame(202, $status, 'accepted');
        expectSame(['ok' => true], $response, 'no account details in the answer');
        expect(!str_contains((string) json_encode($response), 'correct-Horse-9'), 'password is not echoed');
    },

    'http: a bad token is rejected before any upstream call' => function (): void {
        $http = new FakeTransport();
        [$status, $body] = testApp($http)->handle(
            'POST',
            '/v1/auth/sign-up/verify',
            ['x-backend-key' => str_repeat('s', 40)],
            json_encode(['email' => 'a@example.test', 'token' => '12'], JSON_THROW_ON_ERROR),
        );
        expectSame(422, $status, 'bad token status');
        expectSame('invalid_input', $body['error'] ?? null, 'bad token error');
        expectSame(0, count($http->requests), 'no upstream call');
    },

    'http: an unreachable upstream becomes a network answer' => function (): void {
        $http = new FakeTransport();
        $http->queue(new TransportException('connection refused'));
        [$status, $body] = testApp($http)->handle(
            'POST',
            '/v1/auth/recovery',
            ['x-backend-key' => str_repeat('s', 40)],
            json_encode(['email' => uniqueEmail('net')], JSON_THROW_ON_ERROR),
        );
        expectSame(503, $status, 'network status');
        expectSame('network', $body['error'] ?? null, 'network error');
    },

    'http: upstream error details never reach the client' => function (): void {
        $http = new FakeTransport();
        $http->queue(new HttpResponse(500, ['msg' => 'internal secret detail']));
        [$status, $body] = testApp($http)->handle(
            'POST',
            '/v1/auth/recovery',
            ['x-backend-key' => str_repeat('s', 40)],
            json_encode(['email' => uniqueEmail('leak')], JSON_THROW_ON_ERROR),
        );
        expectSame(502, $status, 'server status');
        expectSame('server', $body['error'] ?? null, 'server error');
        expect(!str_contains((string) json_encode($body), 'secret detail'), 'upstream text is not returned');
    },

    'email change: one code goes to the current address and one to the new address' => function (): void {
        $http = new FakeTransport();
        $http->queue(otpResponse('100200'));
        $http->queue(otpResponse('300400'));
        $http->queue(sentResponse());
        $http->queue(sentResponse());
        $current = uniqueEmail('change-from');
        $new = uniqueEmail('change-to');

        testService($http)->requestEmailChange($current, $new);

        expectSame('email_change_current', $http->requests[0]['json']['type'] ?? null, 'current code type');
        expectSame($current, $http->requests[0]['json']['email'] ?? null, 'current code is for the current address');
        expectSame($new, $http->requests[0]['json']['new_email'] ?? null, 'new address is passed to Supabase');
        expectSame('email_change_new', $http->requests[1]['json']['type'] ?? null, 'new code type');
        expectSame([$current], $http->requests[2]['json']['to'] ?? null, 'first email goes to the current address');
        expect(str_contains((string) $http->requests[2]['json']['html'], '100200'), 'current code is in its email');
        expectSame([$new], $http->requests[3]['json']['to'] ?? null, 'second email goes to the new address');
        expect(str_contains((string) $http->requests[3]['json']['html'], '300400'), 'new code is in its email');
        expectSame(
            'Confirm your new GradePilot email address',
            $http->requests[3]['json']['subject'] ?? null,
            'new-address subject',
        );
    },

    'email change: an address already in use is email_taken' => function (): void {
        $http = new FakeTransport();
        $http->queue(errorResponse(422, 'email_exists'));
        expectKind(
            'email_taken',
            static fn () => testService($http)->requestEmailChange(uniqueEmail('taken-from'), uniqueEmail('taken-to')),
            'address in use',
        );
        expectSame(1, count($http->requests), 'no code is sent for a taken address');
    },

    'email change: the same address is refused without calling Supabase' => function (): void {
        $http = new FakeTransport();
        $same = uniqueEmail('same');
        expectKind(
            'invalid_input',
            static fn () => testService($http)->requestEmailChange($same, $same),
            'same address',
        );
        expectSame(0, count($http->requests), 'no upstream call');
    },

    'email change: step 1 checks only the current address code' => function (): void {
        $http = new FakeTransport();
        $http->queue(new HttpResponse(200, ['msg' => 'Confirmation link accepted. Please proceed to confirm link sent to the other email']));
        $current = uniqueEmail('confirm-from');

        testService($http)->confirmCurrentEmail($current, '100200');

        expectSame(1, count($http->requests), 'one check');
        expectSame('email_change', $http->requests[0]['json']['type'] ?? null, 'verify type');
        expectSame($current, $http->requests[0]['json']['email'] ?? null, 'checked against the current address');
        expectSame('100200', $http->requests[0]['json']['token'] ?? null, 'code value');
    },

    'email change: step 2 checks the new address code and returns the session' => function (): void {
        $http = new FakeTransport();
        $http->queue(sessionResponse());
        $new = uniqueEmail('confirm-to');

        $session = testService($http)->confirmNewEmail($new, '300400');

        expectSame('access-abc', $session['access_token'], 'session for the new address');
        expectSame(1, count($http->requests), 'one check');
        expectSame($new, $http->requests[0]['json']['email'] ?? null, 'checked against the new address');
        expectSame('300400', $http->requests[0]['json']['token'] ?? null, 'code value');
    },

    'email change: a wrong current code is invalid_current_code' => function (): void {
        $http = new FakeTransport();
        $http->queue(errorResponse(403, 'otp_expired'));
        expectKind(
            'invalid_current_code',
            static fn () => testService($http)->confirmCurrentEmail(uniqueEmail('bad-from'), '000000'),
            'wrong current code',
        );
        expectSame(1, count($http->requests), 'one check');
    },

    'email change: a wrong new code is invalid_new_code and the current check is not repeated' => function (): void {
        $http = new FakeTransport();
        $http->queue(errorResponse(403, 'otp_expired'));
        expectKind(
            'invalid_new_code',
            static fn () => testService($http)->confirmNewEmail(uniqueEmail('half-to'), '000000'),
            'wrong new code',
        );
        expectSame(1, count($http->requests), 'only the new code is checked in step 2');
    },

    'http: email change request, then step 1 and step 2 over HTTP' => function (): void {
        $http = new FakeTransport();
        $http->queue(otpResponse('100200'));
        $http->queue(otpResponse('300400'));
        $http->queue(sentResponse());
        $http->queue(sentResponse());
        $app = testApp($http);
        $headers = ['x-backend-key' => str_repeat('s', 40)];
        $from = uniqueEmail('http-change-from');
        $to = uniqueEmail('http-change-to');

        [$status, $body] = $app->handle(
            'POST',
            '/v1/auth/email-change/request',
            $headers,
            json_encode(['currentEmail' => $from, 'newEmail' => $to], JSON_THROW_ON_ERROR),
        );
        expectSame(202, $status, 'request accepted');
        expectSame(['ok' => true], $body, 'request body');

        $http->queue(sessionResponse());
        [$status, $body] = $app->handle(
            'POST',
            '/v1/auth/email-change/confirm-current',
            $headers,
            json_encode(['currentEmail' => $from, 'currentCode' => '100200'], JSON_THROW_ON_ERROR),
        );
        expectSame(200, $status, 'step 1 accepted');
        expectSame(['ok' => true], $body, 'step 1 returns no session');

        $http->queue(sessionResponse());
        [$status, $body] = $app->handle(
            'POST',
            '/v1/auth/email-change/confirm-new',
            $headers,
            json_encode(['newEmail' => $to, 'newCode' => '300400'], JSON_THROW_ON_ERROR),
        );
        expectSame(200, $status, 'step 2 accepted');
        expectSame('access-abc', $body['session']['access_token'] ?? null, 'session is returned');
    },

    'http: verify returns the session tokens to the caller' => function (): void {
        $http = new FakeTransport();
        $http->queue(sessionResponse());
        [$status, $body] = testApp($http)->handle(
            'POST',
            '/v1/auth/recovery/verify',
            ['x-backend-key' => str_repeat('s', 40)],
            json_encode(['email' => uniqueEmail('http-verify'), 'token' => '333444'], JSON_THROW_ON_ERROR),
        );
        expectSame(200, $status, 'verify status');
        expectSame('access-abc', $body['session']['access_token'] ?? null, 'session is returned');
    },
];
