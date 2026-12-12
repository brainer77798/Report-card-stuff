import { describe, expect, it } from 'vitest';
import { computeTermGrades, type TermComputeInput } from '@/lib/calculations/term';

const SCALE = [
  { label: 'A', minPercent: 90, gpaPoints: 4, isPassing: true },
  { label: 'B', minPercent: 80, gpaPoints: 3, isPassing: true },
  { label: 'C', minPercent: 70, gpaPoints: 2, isPassing: true },
  { label: 'F', minPercent: 0, gpaPoints: 0, isPassing: false },
];

const base = (over: Partial<TermComputeInput>): TermComputeInput => ({
  calcMethod: 'total_points',
  roundingMode: 'half_up',
  roundingPrecision: 1,
  categories: [{ id: 'hw', name: 'Homework', weight: 100 }],
  assignments: [
    { id: 'a1', categoryId: 'hw', maxPoints: 100, weight: 1 },
    { id: 'a2', categoryId: 'hw', maxPoints: 50, weight: 1 },
  ],
  results: [],
  students: ['s1'],
  scale: SCALE,
  ...over,
});

describe('computeTermGrades', () => {
  it('uses total points: earned over possible, rounded once at the end', () => {
    const [g] = computeTermGrades(
      base({
        results: [
          { assignmentId: 'a1', studentId: 's1', score: 80, status: 'graded' },
          { assignmentId: 'a2', studentId: 's1', score: 45, status: 'graded' },
        ],
      }),
    );
    // 125 / 150 = 83.33… → 83.3 at one decimal place → B
    expect(g?.percentage).toBe(83.3);
    expect(g?.letter).toBe('B');
    expect(g?.gpaPoints).toBe(3);
    expect(g?.countedItems).toBe(2);
  });

  it('uses average percent: each item counts equally regardless of its maximum', () => {
    const [g] = computeTermGrades(
      base({
        calcMethod: 'average_percent',
        results: [
          { assignmentId: 'a1', studentId: 's1', score: 80, status: 'graded' },
          { assignmentId: 'a2', studentId: 's1', score: 45, status: 'graded' },
        ],
      }),
    );
    // (80% + 90%) / 2 = 85
    expect(g?.percentage).toBe(85);
    expect(g?.letter).toBe('B');
  });

  it('leaves ungraded work out entirely (no result row means no grade yet)', () => {
    const [g] = computeTermGrades(
      base({
        results: [{ assignmentId: 'a1', studentId: 's1', score: 80, status: 'graded' }],
      }),
    );
    // a2 has no result, so it is not counted at all: 80 / 100
    expect(g?.percentage).toBe(80);
    expect(g?.countedItems).toBe(1);
  });

  it('excludes excused work from the denominator', () => {
    const [g] = computeTermGrades(
      base({
        results: [
          { assignmentId: 'a1', studentId: 's1', score: 80, status: 'graded' },
          { assignmentId: 'a2', studentId: 's1', score: null, status: 'excused' },
        ],
      }),
    );
    expect(g?.percentage).toBe(80);
  });

  it('counts missing work as zero by default', () => {
    const [g] = computeTermGrades(
      base({
        results: [
          { assignmentId: 'a1', studentId: 's1', score: 80, status: 'graded' },
          { assignmentId: 'a2', studentId: 's1', score: null, status: 'missing' },
        ],
      }),
    );
    // (80 + 0) / 150 = 53.333… → 53.3
    expect(g?.percentage).toBe(53.3);
    expect(g?.letter).toBe('F');
  });

  it('returns no percentage and no letter for a student with nothing graded', () => {
    const [g] = computeTermGrades(base({ results: [] }));
    expect(g?.percentage).toBeNull();
    expect(g?.letter).toBeNull();
  });

  it('weights categories and renormalises when one has no graded work', () => {
    const [g] = computeTermGrades(
      base({
        categories: [
          { id: 'hw', name: 'Homework', weight: 50 },
          { id: 'ex', name: 'Exams', weight: 50 },
        ],
        assignments: [
          { id: 'a1', categoryId: 'hw', maxPoints: 100, weight: 1 },
          { id: 'e1', categoryId: 'ex', maxPoints: 100, weight: 1 },
        ],
        calcMethod: 'average_percent',
        results: [{ assignmentId: 'a1', studentId: 's1', score: 90, status: 'graded' }],
      }),
    );
    // Only homework has counted work, so its 90% carries the whole grade.
    expect(g?.percentage).toBe(90);
    expect(g?.letter).toBe('A');
  });
});
