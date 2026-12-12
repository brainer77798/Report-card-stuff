export type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused';

export interface AttendanceSummary {
  present: number;
  absent: number;
  late: number;
  excused: number;
  total: number;
  /** Percentage of countable days attended, or null when there is nothing to count. */
  rate: number | null;
}

/**
 * Attendance rate = attended / (recorded − excused).
 * Excused days are removed from the denominator; late counts as attended unless `lateCountsAsPresent` is false.
 */
export function summarizeAttendance(
  statuses: Iterable<AttendanceStatus>,
  opts: { lateCountsAsPresent?: boolean } = {},
): AttendanceSummary {
  const lateOk = opts.lateCountsAsPresent ?? true;
  const s: AttendanceSummary = { present: 0, absent: 0, late: 0, excused: 0, total: 0, rate: null };
  for (const st of statuses) {
    s[st]++;
    s.total++;
  }
  const denominator = s.total - s.excused;
  const attended = s.present + (lateOk ? s.late : 0);
  s.rate = denominator > 0 ? Math.round((attended / denominator) * 1000) / 10 : null;
  return s;
}
