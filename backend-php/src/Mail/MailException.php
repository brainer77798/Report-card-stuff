<?php

declare(strict_types=1);

namespace GradePilot\Backend\Mail;

/** Resend refused the message (for example, the test sender only delivers to the account owner). */
final class MailException extends \RuntimeException
{
    public function __construct(public readonly int $status)
    {
        parent::__construct('Email provider request failed (HTTP ' . $status . ').');
    }
}
