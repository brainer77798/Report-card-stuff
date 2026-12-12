import { describe, expect, it } from 'vitest';
import { passwordStrength, passwordSchema, emailSchema, otpSchema } from '@/lib/validations/common';
import {
  signUpSchema,
  loginSchema,
  resetPasswordSchema,
  changePasswordSchema,
  confirmEmailChangeSchema,
} from '@/lib/validations/auth';
import { safeNext } from '@/lib/auth/safe-redirect';
import { maskEmail, initials } from '@/lib/utils';
import { can, navFor, primaryRole } from '@/lib/permissions';
import { dbError } from '@/lib/action';

const valid = {
  fullName: 'Ada Lovelace',
  email: 'Ada@Example.com ',
  password: 'Sup3rSecret!!',
  confirmPassword: 'Sup3rSecret!!',
  accountType: 'teacher',
  acceptTerms: true,
} as const;

describe('sign-up validation', () => {
  it('accepts a valid registration and normalises the email', () => {
    const r = signUpSchema.safeParse(valid);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.email).toBe('ada@example.com');
  });
  it.each([
    ['invalid email', { email: 'not-an-email' }, 'email'],
    ['empty email', { email: '' }, 'email'],
    ['short password', { password: 'Ab1', confirmPassword: 'Ab1' }, 'password'],
    [
      'no digit',
      { password: 'NoDigitsHereAtAll', confirmPassword: 'NoDigitsHereAtAll' },
      'password',
    ],
    [
      'no uppercase',
      { password: 'alllowercase123', confirmPassword: 'alllowercase123' },
      'password',
    ],
    ['common password', { password: 'Password123', confirmPassword: 'Password123' }, 'password'],
    ['mismatch', { confirmPassword: 'Different123!!' }, 'confirmPassword'],
    ['terms not accepted', { acceptTerms: false }, 'acceptTerms'],
    ['bad role', { accountType: 'platform_admin' }, 'accountType'],
    ['short name', { fullName: 'A' }, 'fullName'],
  ])('rejects %s', (_label, patch, field) => {
    const r = signUpSchema.safeParse({ ...valid, ...patch });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues.some((i) => i.path[0] === field)).toBe(true);
  });
  it('can never request platform_admin as an account type', () => {
    expect(signUpSchema.shape.accountType.options).not.toContain('platform_admin');
  });
});

describe('password strength meter and schema', () => {
  it('scores weak → strong', () => {
    expect(passwordStrength('').score).toBe(0);
    expect(passwordStrength('password').score).toBe(0);
    expect(passwordStrength('aaaaaaaaaa').score).toBe(0);
    expect(passwordStrength('Abcdefgh1').score).toBeLessThanOrEqual(2);
    expect(passwordStrength('Correct-Horse-Battery-9').score).toBe(4);
    expect(passwordStrength('short').hints).toContain('Use at least 10 characters');
  });
  it('enforces the schema rules', () => {
    expect(passwordSchema.safeParse('Sup3rSecret!!').success).toBe(true);
    expect(passwordSchema.safeParse('x'.repeat(129) + 'A1').success).toBe(false);
  });
});

describe('other auth schemas', () => {
  it('validates OTP codes as exactly six digits', () => {
    for (const bad of ['12345', '1234567', 'abcdef', '12 456', ''])
      expect(otpSchema.safeParse(bad).success).toBe(false);
    expect(otpSchema.safeParse(' 123456 ').success).toBe(true);
  });
  it('validates email', () => {
    expect(emailSchema.safeParse('a@b').success).toBe(false);
    expect(emailSchema.safeParse('x'.repeat(250) + '@a.co').success).toBe(false);
  });
  it('login requires a password but does not enforce strength (legacy accounts)', () => {
    expect(loginSchema.safeParse({ email: 'a@b.co', password: 'x' }).success).toBe(true);
    expect(loginSchema.safeParse({ email: 'a@b.co', password: '' }).success).toBe(false);
  });
  it('reset password requires matching strong passwords', () => {
    expect(
      resetPasswordSchema.safeParse({ password: 'Sup3rSecret!!', confirmPassword: 'Sup3rSecret!!' })
        .success,
    ).toBe(true);
    expect(
      resetPasswordSchema.safeParse({ password: 'Sup3rSecret!!', confirmPassword: 'nope' }).success,
    ).toBe(false);
  });
  it('change password rejects reuse of the current password', () => {
    expect(
      changePasswordSchema.safeParse({
        currentPassword: 'Sup3rSecret!!',
        password: 'Sup3rSecret!!',
        confirmPassword: 'Sup3rSecret!!',
      }).success,
    ).toBe(false);
  });
  it('email change confirmation needs at least one code', () => {
    expect(confirmEmailChangeSchema.safeParse({}).success).toBe(false);
    expect(confirmEmailChangeSchema.safeParse({ newCode: '123456' }).success).toBe(true);
  });
});

describe('safeNext (open-redirect protection)', () => {
  it('allows ordinary in-app paths', () => {
    expect(safeNext('/gradebook?class=1')).toBe('/gradebook?class=1');
  });
  it.each([
    '//evil.com',
    '/\\evil.com',
    'https://evil.com',
    'javascript:alert(1)',
    '/%2f%2fevil.com',
    '/api/secrets',
    '/auth/callback',
    '',
    null,
    undefined,
    '/a\nb',
  ])('rejects %j', (v) => {
    expect(safeNext(v as string | null)).toBe('/dashboard');
  });
});

describe('formatting helpers', () => {
  it('masks emails and builds initials', () => {
    expect(maskEmail('jordan@example.com')).toMatch(/^jo•+@example\.com$/);
    expect(maskEmail('a@b.co')).toMatch(/@b\.co$/);
    expect(maskEmail('a@b.co')).not.toContain('a@');
    expect(initials('Ada Lovelace')).toBe('AL');
    expect(initials('')).toBe('?');
  });
});

describe('permission matrix', () => {
  it('limits administration to the right roles', () => {
    expect(can(['student'], 'gradebook.edit')).toBe(false);
    expect(can(['teacher'], 'gradebook.edit')).toBe(true);
    expect(can(['teacher'], 'members.manage')).toBe(false);
    expect(can(['school_admin'], 'members.manage')).toBe(true);
    expect(can(['teacher'], 'platform.manage')).toBe(false);
    expect(can(['school_admin', 'teacher'], 'platform.manage')).toBe(false);
    expect(can(['platform_admin'], 'platform.manage')).toBe(true);
    expect(can(['platform_admin'], 'gradebook.edit')).toBe(false);
    expect(can(['student'], 'students.view')).toBe(false);
  });
  it('chooses the primary dashboard and navigation per role', () => {
    expect(primaryRole(['school_admin', 'teacher'])).toBe('teacher');
    expect(primaryRole(['student'])).toBe('student');
    expect(primaryRole([])).toBeNull();
    expect(navFor(['student']).map((n) => n.href)).not.toContain('/gradebook');
    expect(navFor(['student']).map((n) => n.href)).toContain('/grades');
    expect(navFor(['teacher']).map((n) => n.href)).toContain('/gradebook');
    expect(navFor(['teacher']).map((n) => n.href)).not.toContain('/teachers');
    expect(navFor(['platform_admin']).map((n) => n.href)).toEqual([
      '/dashboard',
      '/schools',
      '/notifications',
      '/audit',
      '/settings',
    ]);
  });
});

describe('database error mapping', () => {
  it('shows only safe messages', () => {
    expect(
      dbError({ code: 'P0001', message: 'Category weights must total 100% (currently 90)' }),
    ).toMatch(/must total 100/);
    expect(
      dbError({
        code: '23505',
        message: 'duplicate key value violates unique constraint "x_pkey" detail: secret',
      }),
    ).toBe('That already exists.');
    expect(dbError({ code: 'XX000', message: 'internal: relation foo' })).not.toContain('relation');
    expect(
      dbError({
        code: '42501',
        message: 'new row violates row-level security policy for table "x"',
      }),
    ).toBe('You do not have permission to do that.');
    expect(dbError(null)).toMatch(/went wrong/);
  });
});
