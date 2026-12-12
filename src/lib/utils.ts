import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function initials(name: string | null | undefined) {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return ((parts[0]![0] ?? '') + (parts.length > 1 ? (parts.at(-1)![0] ?? '') : '')).toUpperCase();
}

export function formatPercent(value: number | null | undefined, digits = 1) {
  return value === null || value === undefined || Number.isNaN(value)
    ? '—'
    : `${value.toFixed(digits)}%`;
}

export function formatDate(
  value: string | Date | null | undefined,
  opts: Intl.DateTimeFormatOptions = { dateStyle: 'medium' },
  timeZone?: string,
) {
  if (!value) return '—';
  const d =
    typeof value === 'string'
      ? new Date(value.length === 10 ? `${value}T00:00:00Z` : value)
      : value;
  return new Intl.DateTimeFormat('en', {
    ...opts,
    timeZone: value.toString().length === 10 ? 'UTC' : timeZone,
  }).format(d);
}

export function formatDateTime(value: string | null | undefined, timeZone?: string) {
  return formatDate(value, { dateStyle: 'medium', timeStyle: 'short' }, timeZone);
}

export function pluralize(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

/** Masks an email for display: jo***@gmail.com */
export function maskEmail(email: string) {
  const [local = '', domain = ''] = email.split('@');
  if (!domain) return email;
  const visible = local.slice(0, Math.min(2, Math.max(1, local.length - 1)));
  return `${visible}${'•'.repeat(Math.max(3, local.length - visible.length))}@${domain}`;
}

export function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}
