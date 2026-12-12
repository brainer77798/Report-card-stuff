import { z } from 'zod';
import { isValidTimeZone } from '@/lib/calculations/dates';
import { emailSchema, isoDateSchema, passwordSchema, uuidSchema } from '@/lib/validations/common';

/**
 * Shared validation for every academic feature. These schemas run in the browser (instant feedback) and again on
 * the server inside each action, so a client can never skip them. Numeric and date fields are strings in the
 * schema so react-hook-form inputs type-check; actions convert them with the helpers below.
 */

const tooLong = (max: number) => `Use at most ${max} characters`;
const text = (max: number, min = 0) =>
  z
    .string()
    .trim()
    .min(min, min === 1 ? 'This field is required' : `Use at least ${min} characters`)
    .max(max, tooLong(max));
const optionalText = (max: number) => z.string().trim().max(max, tooLong(max));
const decimalString = (label: string) =>
  z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,2})?$/, `${label} must be a number`);
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex colour such as #4f46e5');
const timeString = z.string().regex(/^\d{2}:\d{2}$/, 'Use the format HH:MM');
const optionalUuid = z.union([z.literal(''), uuidSchema]);
const optionalEmail = z.union([z.literal(''), emailSchema]);

export const SCHOOL_ROLE_VALUES = ['school_admin', 'teacher', 'student'] as const;
export const STUDENT_STATUS_VALUES = ['active', 'inactive', 'graduated', 'withdrawn'] as const;
export const RESULT_STATUS_VALUES = ['pending', 'graded', 'missing', 'excused'] as const;
export const ATTENDANCE_VALUES = ['present', 'absent', 'late', 'excused'] as const;
export const ASSIGNMENT_KIND_VALUES = ['assignment', 'assessment'] as const;
export const PUBLISH_STATUS_VALUES = ['draft', 'published', 'archived'] as const;
export const EVENT_CATEGORY_VALUES = [
  'class',
  'assignment',
  'exam',
  'study',
  'school_event',
  'reminder',
  'milestone',
] as const;
export const REPORT_KIND_VALUES = [
  'grade_report',
  'class_report',
  'attendance_report',
  'term_summary',
] as const;

/** Converts "" to null for optional database columns. */
export const nullIfEmpty = <T extends string>(value: T | undefined | null): T | null =>
  value && value.length > 0 ? value : null;
/** Parses a validated numeric string. Callers must have run the schema first. */
export const toNumber = (value: string): number => Number(value);

export const schoolSettingsSchema = z.object({
  name: text(160, 2),
  timezone: z.string().refine(isValidTimeZone, 'Choose a valid time zone'),
  contactEmail: optionalEmail,
  contactPhone: optionalText(40),
  address: optionalText(300),
  country: optionalText(80),
});
export type SchoolSettingsInput = z.infer<typeof schoolSettingsSchema>;

export const createSchoolSchema = z.object({
  name: text(160, 2),
  timezone: z.string().refine(isValidTimeZone, 'Choose a valid time zone'),
  contactEmail: optionalEmail,
  adminEmail: emailSchema,
});

export const academicYearSchema = z
  .object({
    name: text(80, 1),
    startsOn: isoDateSchema,
    endsOn: isoDateSchema,
  })
  .refine((v) => v.endsOn > v.startsOn, {
    message: 'The end date must be after the start date',
    path: ['endsOn'],
  });

export const academicTermSchema = z
  .object({
    yearId: uuidSchema,
    name: text(80, 1),
    startsOn: isoDateSchema,
    endsOn: isoDateSchema,
    sortOrder: z.string().regex(/^\d{1,2}$/, 'Use a number from 0 to 99'),
  })
  .refine((v) => v.endsOn > v.startsOn, {
    message: 'The end date must be after the start date',
    path: ['endsOn'],
  });

export const inviteSchema = z
  .object({
    role: z.enum(['school_admin', 'teacher', 'student']),
    email: optionalEmail,
    studentId: optionalUuid,
  })
  .refine((v) => v.role !== 'student' || v.studentId !== '' || v.email !== '', {
    message: 'Choose a student record or enter an email address',
    path: ['studentId'],
  });

export const subjectSchema = z.object({
  name: text(120, 1),
  code: optionalText(24),
  description: optionalText(500),
  color: hexColor,
  categoryTemplate: z.string().max(1000, 'Keep the template under 1000 characters'),
});

export const classSchema = z.object({
  academicYearId: uuidSchema,
  name: text(120, 1),
  gradeLevel: optionalText(40),
  section: optionalText(20),
  room: optionalText(40),
  capacity: z.string().regex(/^(\d{1,3})?$/, 'Use a whole number up to 999'),
  homeroomTeacherId: optionalUuid,
});

export const assignSubjectSchema = z.object({
  classId: uuidSchema,
  subjectId: uuidSchema,
  teacherId: optionalUuid,
});

export const studentSchema = z.object({
  fullName: text(120, 1),
  studentNumber: optionalText(40),
  email: optionalEmail,
  gradeLevel: optionalText(40),
  enrollmentDate: isoDateSchema,
  status: z.enum(['active', 'inactive', 'graduated', 'withdrawn']),
});

export const categorySchema = z.object({
  id: z.string().optional(),
  name: text(60, 1),
  weight: z
    .string()
    .regex(/^\d{1,3}(\.\d{1,2})?$/, 'Enter a weight from 0 to 100')
    .refine((v) => Number(v) <= 100, 'Weight cannot exceed 100'),
  dropLowest: z.string().regex(/^\d{1,2}$/, 'Use a whole number'),
});
export const categoriesSchema = z
  .object({ categories: z.array(categorySchema).min(1, 'Add at least one category') })
  .refine((v) => Math.abs(v.categories.reduce((s, c) => s + Number(c.weight), 0) - 100) < 0.001, {
    message: 'Category weights must total exactly 100%',
    path: ['categories'],
  });

export const assignmentSchema = z.object({
  classSubjectId: uuidSchema,
  kind: z.enum(['assignment', 'assessment']),
  title: text(160, 1),
  description: optionalText(5000),
  dueDate: z.union([z.literal(''), isoDateSchema]),
  dueTime: z.union([z.literal(''), timeString]),
  maxPoints: decimalString('Maximum points').refine(
    (v) => Number(v) > 0,
    'Maximum points must be greater than zero',
  ),
  weight: decimalString('Weight').refine((v) => Number(v) > 0, 'Weight must be greater than zero'),
  categoryId: optionalUuid,
  termId: optionalUuid,
  allowExtraCredit: z.boolean(),
  allowSubmissions: z.boolean(),
  status: z.enum(['draft', 'published', 'archived']),
});

export const gradingSettingsSchema = z.object({
  calcMethod: z.enum(['total_points', 'average_percent']),
  roundingMode: z.enum(['half_up', 'half_even', 'floor', 'ceil']),
  roundingPrecision: z.string().regex(/^[0-4]$/, 'Choose a precision from 0 to 4 decimal places'),
  scaleId: optionalUuid,
});

export const resultSchema = z.object({
  assignmentId: uuidSchema,
  studentId: uuidSchema,
  score: z.union([z.literal(''), decimalString('Score')]),
  status: z.enum(['pending', 'graded', 'missing', 'excused']),
  isLate: z.boolean(),
});

export const correctionSchema = resultSchema.extend({
  reason: text(500, 3),
});

export const commentSchema = z.object({
  resultId: uuidSchema,
  body: text(2000, 1),
  visibleToStudent: z.boolean(),
});

export const attendanceSchema = z.object({
  classId: uuidSchema,
  date: isoDateSchema,
  records: z
    .array(
      z.object({
        studentId: uuidSchema,
        status: z.enum(['present', 'absent', 'late', 'excused']),
        note: optionalText(500),
      }),
    )
    .min(1, 'There are no students to record'),
});

export const eventSchema = z
  .object({
    title: text(160, 1),
    description: optionalText(2000),
    date: isoDateSchema,
    startTime: z.union([z.literal(''), timeString]),
    endTime: z.union([z.literal(''), timeString]),
    allDay: z.boolean(),
    category: z.enum(EVENT_CATEGORY_VALUES),
    visibility: z.enum(['private', 'class', 'school']),
    classId: optionalUuid,
    reminder: z.enum(['none', '15', '60', '1440']),
  })
  .refine((v) => v.allDay || (v.startTime !== '' && v.endTime !== ''), {
    message: 'Enter a start and end time',
    path: ['startTime'],
  })
  .refine((v) => v.allDay || v.endTime > v.startTime, {
    message: 'The end time must be after the start time',
    path: ['endTime'],
  })
  .refine((v) => v.visibility !== 'class' || v.classId !== '', {
    message: 'Choose a class',
    path: ['classId'],
  });

export const profileSchema = z.object({
  fullName: text(120, 1),
  jobTitle: optionalText(120),
  bio: optionalText(1000),
  teachingSubjects: optionalText(400),
  timezone: z.string().refine(isValidTimeZone, 'Choose a valid time zone'),
  theme: z.enum(['light', 'dark', 'system']),
});

export const notificationPrefsSchema = z.object({
  assignments: z.boolean(),
  deadlines: z.boolean(),
  grades: z.boolean(),
  feedback: z.boolean(),
  attendance: z.boolean(),
  reminders: z.boolean(),
  announcements: z.boolean(),
});

export const passwordChangeSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password'),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    message: 'The passwords do not match',
    path: ['confirmPassword'],
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    message: 'Choose a different password',
    path: ['newPassword'],
  });

export const emailChangeSchema = z.object({ newEmail: emailSchema });

export const reportRequestSchema = z.object({
  kind: z.enum(REPORT_KIND_VALUES),
  format: z.enum(['pdf', 'csv', 'xlsx']),
  classSubjectId: optionalUuid,
  classId: optionalUuid,
  termId: optionalUuid,
  studentId: optionalUuid,
});

/**
 * Parses "Homework: 20" style lines into category templates. Returns null when a line is malformed or the
 * weights do not total 100, so the caller can show a precise message.
 */
export function parseCategoryTemplate(input: string): { name: string; weight: number }[] | null {
  const lines = input
    .split(/\r?\n|;/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0 || lines.length > 12) return null;
  const items: { name: string; weight: number }[] = [];
  for (const line of lines) {
    const match = /^(.{1,60}?)\s*[:=-]\s*(\d{1,3}(?:\.\d{1,2})?)\s*%?$/.exec(line);
    if (!match) return null;
    const weight = Number(match[2]);
    if (weight < 0 || weight > 100) return null;
    items.push({ name: match[1]!.trim(), weight });
  }
  const total = items.reduce((s, i) => s + i.weight, 0);
  return Math.abs(total - 100) < 0.001 ? items : null;
}

export function formatCategoryTemplate(items: { name: string; weight: number }[]): string {
  return items.map((i) => `${i.name}: ${i.weight}`).join('\n');
}
