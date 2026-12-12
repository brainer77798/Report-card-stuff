import { z } from 'zod';

export const emailSchema = z
  .string({ error: 'Email is required' })
  .trim()
  .toLowerCase()
  .min(1, 'Email is required')
  .max(254, 'Email is too long')
  .pipe(z.email({ error: 'Enter a valid email address' }));

export const uuidSchema = z.uuid({ error: 'Invalid identifier' });
export const otpSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Enter the 6-digit code');
export const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD');
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${max} characters`)
    .optional()
    .or(z.literal(''))
    .transform((v) => (v ? v : undefined));

const COMMON_PASSWORDS = new Set([
  'password',
  'password1',
  'password123',
  '1234567890',
  'qwertyuiop',
  'letmein123',
  'iloveyou12',
  'welcome123',
  'admin12345',
  'gradepilot',
]);

export interface PasswordStrength {
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Too weak' | 'Weak' | 'Fair' | 'Good' | 'Strong';
  hints: string[];
}

/** Heuristic strength meter (no network, no external library). The schema below is what actually gates sign-up. */
export function passwordStrength(pw: string): PasswordStrength {
  const hints: string[] = [];
  if (pw.length < 10) hints.push('Use at least 10 characters');
  if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw)) hints.push('Mix upper and lower case letters');
  if (!/\d/.test(pw)) hints.push('Add a number');
  if (!/[^A-Za-z0-9]/.test(pw)) hints.push('Add a symbol for extra strength');
  if (COMMON_PASSWORDS.has(pw.toLowerCase()) || /^(.)\1+$/.test(pw))
    hints.unshift('Avoid common or repeated passwords');

  let score = 0;
  if (pw.length >= 10) score++;
  if (pw.length >= 14) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  score = Math.min(4, Math.max(0, score - (pw.length < 10 ? 1 : 0))) as number;
  if (COMMON_PASSWORDS.has(pw.toLowerCase()) || /^(.)\1+$/.test(pw)) score = 0;
  if (pw.length === 0) score = 0;
  const labels = ['Too weak', 'Weak', 'Fair', 'Good', 'Strong'] as const;
  return { score: score as PasswordStrength['score'], label: labels[score]!, hints };
}

export const passwordSchema = z
  .string({ error: 'Password is required' })
  .min(10, 'Use at least 10 characters')
  .max(128, 'Use at most 128 characters')
  .refine((v) => /[a-z]/.test(v) && /[A-Z]/.test(v), 'Include both upper and lower case letters')
  .refine((v) => /\d/.test(v), 'Include at least one number')
  .refine((v) => !COMMON_PASSWORDS.has(v.toLowerCase()), 'This password is too common');
