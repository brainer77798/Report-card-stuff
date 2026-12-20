<?php

declare(strict_types=1);

namespace GradePilot\Backend\Support;

use GradePilot\Backend\Auth\AuthFailure;

/** Mirrors the rules in src/lib/validations/common.ts and auth.ts. Failures carry no detail, only `invalid_input`. */
final class Validator
{
    public const ACCOUNT_TYPES = ['teacher', 'student', 'school_admin'];

    public static function email(mixed $value): string
    {
        if (!is_string($value)) {
            throw self::invalid();
        }
        $email = strtolower(trim($value));
        if ($email === '' || strlen($email) > 254 || filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            throw self::invalid();
        }

        return $email;
    }

    public static function password(mixed $value): string
    {
        if (!is_string($value)) {
            throw self::invalid();
        }
        $length = mb_strlen($value);
        if ($length < 10 || $length > 128) {
            throw self::invalid();
        }

        return $value;
    }

    public static function token(mixed $value): string
    {
        if (!is_string($value) || preg_match('/^\d{6}$/', $value) !== 1) {
            throw self::invalid();
        }

        return $value;
    }

    public static function fullName(mixed $value): string
    {
        if (!is_string($value)) {
            throw self::invalid();
        }
        $name = trim($value);
        $length = mb_strlen($name);
        if ($length < 2 || $length > 120) {
            throw self::invalid();
        }

        return $name;
    }

    public static function accountType(mixed $value): string
    {
        if (!is_string($value) || !in_array($value, self::ACCOUNT_TYPES, true)) {
            throw self::invalid();
        }

        return $value;
    }

    private static function invalid(): AuthFailure
    {
        return new AuthFailure('invalid_input');
    }
}
