<?php

declare(strict_types=1);

namespace GradePilot\Backend\Mail;

/** Plain, short code emails. Copy matches the Supabase templates in supabase/templates/ and the 15-minute code lifetime. */
final class Templates
{
    /** @return array{subject: string, html: string, text: string} */
    public static function code(string $purpose, string $code): array
    {
        [$subject, $lead] = match ($purpose) {
            'signup' => [
                'Your GradePilot verification code',
                'Use this code to verify your email address and finish creating your GradePilot account.',
            ],
            'recovery' => [
                'Your GradePilot password reset code',
                'Use this code to reset your GradePilot password.',
            ],
            'email_change_current' => [
                'Confirm your GradePilot email change',
                'Use this code to confirm the change of your GradePilot email address. It was sent to your current address.',
            ],
            'email_change_new' => [
                'Confirm your new GradePilot email address',
                'Use this code to confirm this address for your GradePilot account.',
            ],
            default => throw new \InvalidArgumentException('Unknown email purpose.'),
        };

        $expiry = 'This code expires in 15 minutes. If you did not ask for this, you can ignore this email.';
        $safeCode = htmlspecialchars($code, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        $safeLead = htmlspecialchars($lead, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        $safeExpiry = htmlspecialchars($expiry, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');

        $html = '<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;color:#111827">'
            . '<p>' . $safeLead . '</p>'
            . '<p style="font-size:28px;letter-spacing:6px;font-weight:700">' . $safeCode . '</p>'
            . '<p>' . $safeExpiry . '</p>'
            . '<p>GradePilot</p>'
            . '</body></html>';

        $text = $lead . "\n\nYour code: " . $code . "\n\n" . $expiry . "\n\nGradePilot";

        return ['subject' => $subject, 'html' => $html, 'text' => $text];
    }
}
