import { describe, expect, it } from 'vitest';
import { summarizeAttendance } from '@/lib/calculations/attendance';
import {
  addDays,
  daysUntil,
  isOverdue,
  isValidTimeZone,
  termContaining,
  tzOffsetMinutes,
  utcIsoToZoned,
  weekStart,
  zonedToUtcIso,
} from '@/lib/calculations/dates';

describe('summarizeAttendance', () => {
  it('counts late as attended and removes excused days from the denominator', () => {
    const s = summarizeAttendance(['present', 'present', 'late', 'absent', 'excused']);
    expect(s).toMatchObject({ present: 2, late: 1, absent: 1, excused: 1, total: 5 });
    expect(s.rate).toBe(75); // 3 attended / 4 countable
  });
  it('can treat late as not attended', () => {
    expect(summarizeAttendance(['present', 'late'], { lateCountsAsPresent: false }).rate).toBe(50);
  });
  it('returns null instead of dividing by zero', () => {
    expect(summarizeAttendance([]).rate).toBeNull();
    expect(summarizeAttendance(['excused', 'excused']).rate).toBeNull();
  });
  it('rounds to one decimal', () => {
    expect(summarizeAttendance(['present', 'present', 'absent']).rate).toBe(66.7);
  });
});

describe('timezone handling', () => {
  it('validates IANA zones', () => {
    expect(isValidTimeZone('America/New_York')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
  });
  it('converts wall-clock times to UTC across DST', () => {
    expect(zonedToUtcIso('2026-01-15', '09:00', 'America/New_York')).toBe(
      '2026-01-15T14:00:00.000Z',
    ); // EST (UTC-5)
    expect(zonedToUtcIso('2026-07-15', '09:00', 'America/New_York')).toBe(
      '2026-07-15T13:00:00.000Z',
    ); // EDT (UTC-4)
    expect(zonedToUtcIso('2026-07-15', '09:00', 'Europe/London')).toBe('2026-07-15T08:00:00.000Z'); // BST
    expect(zonedToUtcIso('2026-03-10', '12:00', 'Asia/Kolkata')).toBe('2026-03-10T06:30:00.000Z'); // +5:30
    expect(zonedToUtcIso('2026-03-10', '12:00', 'UTC')).toBe('2026-03-10T12:00:00.000Z');
  });
  it('round-trips through UTC', () => {
    for (const tz of ['America/Los_Angeles', 'Australia/Sydney', 'Asia/Tokyo', 'UTC']) {
      const iso = zonedToUtcIso('2026-10-04', '23:30', tz);
      expect(utcIsoToZoned(iso, tz)).toEqual({ date: '2026-10-04', time: '23:30' });
    }
  });
  it('reports offsets in minutes east of UTC', () => {
    expect(tzOffsetMinutes(Date.UTC(2026, 0, 1), 'America/New_York')).toBe(-300);
    expect(tzOffsetMinutes(Date.UTC(2026, 6, 1), 'Europe/Paris')).toBe(120);
  });
  it('a day boundary differs between zones for the same instant', () => {
    const iso = '2026-05-01T23:30:00.000Z';
    expect(utcIsoToZoned(iso, 'UTC').date).toBe('2026-05-01');
    expect(utcIsoToZoned(iso, 'Asia/Tokyo').date).toBe('2026-05-02');
  });
});

describe('date helpers', () => {
  it('computes overdue and days until', () => {
    const now = new Date('2026-05-01T12:00:00Z');
    expect(isOverdue('2026-05-01T11:59:00Z', now)).toBe(true);
    expect(isOverdue('2026-05-01T12:01:00Z', now)).toBe(false);
    expect(isOverdue(null, now)).toBe(false);
    expect(daysUntil('2026-05-04T12:00:00Z', now)).toBe(3);
    expect(daysUntil('2026-04-29T12:00:00Z', now)).toBeLessThan(0);
  });
  it('finds the term containing a date, inclusive of both ends', () => {
    const terms = [
      { id: 't1', starts_on: '2026-09-01', ends_on: '2026-12-15' },
      { id: 't2', starts_on: '2027-01-05', ends_on: '2027-03-30' },
    ];
    expect(termContaining('2026-09-01', terms)?.id).toBe('t1');
    expect(termContaining('2026-12-15', terms)?.id).toBe('t1');
    expect(termContaining('2026-12-20', terms)).toBeNull();
  });
  it('computes ISO week starts and day addition across month ends', () => {
    expect(weekStart('2026-05-03')).toBe('2026-04-27'); // Sunday → previous Monday
    expect(weekStart('2026-05-04')).toBe('2026-05-04');
    expect(addDays('2026-02-27', 3)).toBe('2026-03-02');
  });
});
