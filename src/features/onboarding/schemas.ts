import { z } from 'zod';
import { emailSchema, isoDateSchema } from '@/lib/validations/common';
import { isValidTimeZone } from '@/lib/calculations/dates';

const fullName = z.string().trim().min(2, 'Enter your full name').max(120);
const tz = z.string().refine(isValidTimeZone, 'Choose a valid time zone');

export const createSchoolOnboardingSchema = z
  .object({
    fullName,
    kind: z.enum(['school', 'individual']),
    schoolName: z.string().trim().min(2, 'Enter a name (2+ characters)').max(160),
    country: z.string().trim().max(80).optional().or(z.literal('')),
    contactEmail: emailSchema.optional().or(z.literal('')),
    timezone: tz,
    yearName: z.string().trim().min(1, 'Name the academic year').max(80),
    yearStart: isoDateSchema,
    yearEnd: isoDateSchema,
    jobTitle: z.string().trim().max(120).optional().or(z.literal('')),
    teachingSubjects: z.string().trim().max(300).optional().or(z.literal('')),
  })
  .refine((v) => v.yearEnd > v.yearStart, {
    path: ['yearEnd'],
    message: 'The year must end after it starts',
  })
  .refine(
    (v) => (new Date(v.yearEnd).getTime() - new Date(v.yearStart).getTime()) / 86_400_000 >= 30,
    { path: ['yearEnd'], message: 'An academic year must span at least 30 days' },
  );
export type CreateSchoolOnboardingInput = z.infer<typeof createSchoolOnboardingSchema>;

export const joinSchoolSchema = z.object({
  fullName,
  inviteCode: z.string().trim().min(16, 'Paste the full invitation code').max(128),
  jobTitle: z.string().trim().max(120).optional().or(z.literal('')),
  teachingSubjects: z.string().trim().max(300).optional().or(z.literal('')),
});
export type JoinSchoolInput = z.infer<typeof joinSchoolSchema>;

export const acceptInviteSchema = z.object({
  inviteCode: z.string().trim().min(16, 'Paste the full invitation code').max(128),
});

export const createSchoolSchema = z
  .object({
    schoolName: z.string().trim().min(2).max(160),
    kind: z.enum(['school', 'individual']),
    country: z.string().trim().max(80).optional().or(z.literal('')),
    contactEmail: emailSchema.optional().or(z.literal('')),
    timezone: tz,
    yearName: z.string().trim().min(1).max(80),
    yearStart: isoDateSchema,
    yearEnd: isoDateSchema,
  })
  .refine((v) => v.yearEnd > v.yearStart, {
    path: ['yearEnd'],
    message: 'The year must end after it starts',
  });

export function splitSubjects(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 12);
}
