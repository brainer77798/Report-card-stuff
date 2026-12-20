<?php

declare(strict_types=1);

namespace GradePilot\Backend\Mail;

use GradePilot\Backend\Config;
use GradePilot\Backend\Http\HttpTransport;

/** Sends transactional email through the Resend HTTP API. The message body is never logged. */
final class ResendMailer
{
    public function __construct(
        private readonly Config $config,
        private readonly HttpTransport $http,
    ) {
    }

    /** @throws MailException when Resend refuses the message */
    public function send(string $to, string $subject, string $html, string $text): void
    {
        $response = $this->http->send(
            'POST',
            $this->config->resendApiUrl,
            ['Authorization' => 'Bearer ' . $this->config->resendApiKey],
            [
                'from' => $this->config->mailFrom,
                'to' => [$to],
                'subject' => $subject,
                'html' => $html,
                'text' => $text,
            ],
        );
        if (!$response->ok()) {
            throw new MailException($response->status);
        }
    }
}
