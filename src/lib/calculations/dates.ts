/** Timezone-safe date helpers built on Intl (no extra dependency). Events are stored as UTC instants plus an IANA zone. */

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Offset (minutes east of UTC) of `timeZone` at the UTC instant `utcMs`. */
export function tzOffsetMinutes(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(utcMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  return Math.round((asUtc - Math.floor(utcMs / 1000) * 1000) / 60000);
}

/** Wall-clock `date` (YYYY-MM-DD) + `time` (HH:mm) in `timeZone` → UTC ISO string. Handles DST transitions. */
export function zonedToUtcIso(date: string, time: string, timeZone: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [hh, mm] = time.split(':').map(Number) as [number, number];
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let utc = guess - tzOffsetMinutes(guess, timeZone) * 60000;
  const second = tzOffsetMinutes(utc, timeZone);
  utc = guess - second * 60000;
  return new Date(utc).toISOString();
}

export function utcIsoToZoned(iso: string, timeZone: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${get('hour')}:${get('minute')}`,
  };
}

export function isOverdue(dueIso: string | null | undefined, now: Date = new Date()): boolean {
  return !!dueIso && new Date(dueIso).getTime() < now.getTime();
}

/** Whole days from `now` until `iso` (negative when past), by calendar proximity rather than 24h blocks. */
export function daysUntil(iso: string, now: Date = new Date()): number {
  return Math.ceil((new Date(iso).getTime() - now.getTime()) / 86_400_000);
}

export interface TermLike {
  id: string;
  starts_on: string;
  ends_on: string;
}
export function termContaining<T extends TermLike>(dateYmd: string, terms: T[]): T | null {
  return terms.find((t) => dateYmd >= t.starts_on && dateYmd <= t.ends_on) ?? null;
}

export function todayInZone(timeZone: string, now: Date = new Date()): string {
  return utcIsoToZoned(now.toISOString(), timeZone).date;
}

/** Monday-based ISO week start for a YYYY-MM-DD date. */
export function weekStart(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day);
  return d.toISOString().slice(0, 10);
}

export function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
