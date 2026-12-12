import { z } from 'zod';
import { emailSchema, otpSchema, passwordSchema } from './common';

export const ACCOUNT_TYPES = [
  { value: 'teacher', label: 'Teacher', description: 'Manage classes, grades and attendance' },
  { value: 'student', label: 'Student', description: 'View grades, assignments and your planner' },
  {
    value: 'school_admin',
    label: 'School administrator',
    description: 'Set up and run a school or institution',
  },
] as const;

export const signUpSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Enter your full name').max(120, 'Name is too long'),
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string().min(1, 'Confirm your password'),
    accountType: z.enum(['teacher', 'student', 'school_admin'], {
      error: 'Choose an account type',
    }),
    acceptTerms: z.literal(true, { error: 'You must accept the terms and privacy policy' }),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });
export type SignUpInput = z.infer<typeof signUpSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password'),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const otpFormSchema = z.object({ token: otpSchema });
export type OtpInput = z.infer<typeof otpFormSchema>;

export const forgotPasswordSchema = z.object({ email: emailSchema });
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    password: passwordSchema,
    confirmPassword: z.string().min(1, 'Confirm your new password'),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password'),
    password: passwordSchema,
    confirmPassword: z.string().min(1, 'Confirm your new password'),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  })
  .refine((v) => v.password !== v.currentPassword, {
    path: ['password'],
    message: 'Choose a different password',
  });
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const changeEmailSchema = z.object({ email: emailSchema });
export const confirmEmailChangeSchema = z
  .object({
    newCode: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'Enter the 6-digit code')
      .optional()
      .or(z.literal('')),
    currentCode: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'Enter the 6-digit code')
      .optional()
      .or(z.literal('')),
  })
  .refine((v) => Boolean(v.newCode || v.currentCode), {
    path: ['newCode'],
    message: 'Enter at least one code',
  });
