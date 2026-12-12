/** Must match the `assignment-attachments` bucket configuration in supabase/migrations/20261212000009_storage.sql. */
export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;

export const ATTACHMENT_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'text/plain',
  'text/csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
] as const;

export const PROGRESS_VALUES = ['not_started', 'in_progress', 'submitted', 'completed'] as const;
export type ProgressValue = (typeof PROGRESS_VALUES)[number];

export const PROGRESS_LABEL: Record<ProgressValue, string> = {
  not_started: 'Not started',
  in_progress: 'In progress',
  submitted: 'Submitted',
  completed: 'Completed',
};

/** Turns an uploaded file name into a safe storage segment. The UUID prefix keeps names unique inside the folder. */
export function storageFileName(name: string) {
  const cleaned = name
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(-120);
  return cleaned.length > 0 ? cleaned : 'attachment';
}
