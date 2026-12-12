import { describe, expect, it } from 'vitest';
import {
  calculateCategory,
  calculateGrade,
  diffTermGrades,
  letterFor,
  mean,
  median,
  percentage,
  roundTo,
  weightsTotal,
  weightsValid,
  type CategoryConfig,
  type GradeConfig,
  type GradeItem,
  type ScaleLevel,
} from '@/lib/calculations/grading';

const cats: CategoryConfig[] = [
  { id: 'hw', name: 'Homework', weight: 20 },
  { id: 'qz', name: 'Quizzes', weight: 20 },
  { id: 'ts', name: 'Tests', weight: 30 },
  { id: 'ex', name: 'Exams', weight: 30 },
];
const cfg = (over: Partial<GradeConfig> = {}): GradeConfig => ({
  calcMethod: 'total_points',
  roundingMode: 'half_up',
  roundingPrecision: 2,
  categories: cats,
  ...over,
});
const item = (
  id: string,
  categoryId: string | null,
  score: number | null,
  maxPoints = 100,
  status: GradeItem['status'] = 'graded',
  weight = 1,
): GradeItem => ({ id, categoryId, score, maxPoints, status, weight });

describe('roundTo', () => {
  it('rounds half up without binary floating-point drift', () => {
    expect(roundTo(1.005, 2)).toBe(1.01);
    expect(roundTo(2.675, 2)).toBe(2.68);
    expect(roundTo(-1.005, 2)).toBe(-1.01);
    expect(roundTo(0.5, 0)).toBe(1);
    expect(roundTo(1e-7, 2)).toBe(0);
  });
  it('supports half-even, floor and ceil', () => {
    expect(roundTo(2.5, 0, 'half_even')).toBe(2);
    expect(roundTo(3.5, 0, 'half_even')).toBe(4);
    expect(roundTo(0.125, 2, 'half_even')).toBe(0.12);
    expect(roundTo(89.999, 2, 'floor')).toBe(89.99);
    expect(roundTo(89.001, 2, 'ceil')).toBe(89.01);
    expect(roundTo(90, 2, 'floor')).toBe(90);
    expect(roundTo(90, 2, 'ceil')).toBe(90);
  });
  it('clamps precision and keeps non-finite values', () => {
    expect(roundTo(1.23456789, 10)).toBe(1.234568);
    expect(roundTo(NaN, 2)).toBeNaN();
    expect(Object.is(roundTo(-0.0001, 2), 0)).toBe(true);
  });
});

describe('percentage', () => {
  it('avoids division by zero and tolerates null', () => {
    expect(percentage(5, 0)).toBeNull();
    expect(percentage(null, 10)).toBeNull();
    expect(percentage(7.5, 10)).toBe(75);
  });
});

describe('weights', () => {
  it('validates that weights total 100', () => {
    expect(weightsTotal(cats)).toBe(100);
    expect(weightsValid(cats)).toBe(true);
    expect(weightsValid([{ weight: 50 }, { weight: 49 }])).toBe(false);
    expect(weightsValid([{ weight: 33.33 }, { weight: 33.33 }, { weight: 33.34 }])).toBe(true);
    expect(weightsValid([])).toBe(false);
  });
});

describe('calculateGrade — weighted categories (Homework 20, Quizzes 20, Tests 30, Exams 30)', () => {
  const items = [
    item('h1', 'hw', 90),
    item('h2', 'hw', 100), // 95%
    item('q1', 'qz', 80),
    item('q2', 'qz', 70), // 75%
    item('t1', 'ts', 60), // 60%
    item('e1', 'ex', 88), // 88%
  ];
  it('computes the weighted average exactly', () => {
    const r = calculateGrade(items, cfg());
    // 95*.2 + 75*.2 + 60*.3 + 88*.3 = 19 + 15 + 18 + 26.4 = 78.4
    expect(r.percentage).toBe(78.4);
    expect(r.categories.map((c) => c.percent)).toEqual([95, 75, 60, 88]);
    expect(r.countedItems).toBe(6);
  });
  it('renormalises weights when a category has no graded work yet', () => {
    const r = calculateGrade(
      items.filter((i) => i.categoryId !== 'ex'),
      cfg(),
    );
    // (95*20 + 75*20 + 60*30) / 70 = 5200/70 = 74.2857…
    expect(r.rawPercentage).toBeCloseTo(74.2857, 3);
    expect(r.percentage).toBe(74.29);
    expect(r.categories.find((c) => c.categoryId === 'ex')!.effectiveWeight).toBe(0);
    expect(r.categories.find((c) => c.categoryId === 'hw')!.effectiveWeight).toBeCloseTo(28.57, 2);
  });
  it('returns null (not NaN or 0) when nothing is graded', () => {
    expect(calculateGrade([], cfg()).percentage).toBeNull();
    expect(calculateGrade([item('x', 'hw', null, 100, 'pending')], cfg()).percentage).toBeNull();
    expect(calculateGrade([item('x', 'hw', null, 100, 'excused')], cfg()).percentage).toBeNull();
  });
  it('excludes excused work and counts missing work as zero by default', () => {
    const base = [item('h1', 'hw', 80), item('h2', 'hw', null, 100, 'excused')];
    expect(calculateGrade(base, cfg()).percentage).toBe(80);
    const withMissing = [...base, item('h3', 'hw', null, 100, 'missing')];
    expect(calculateGrade(withMissing, cfg()).percentage).toBe(40);
    expect(calculateGrade(withMissing, cfg({ missingAsZero: false })).percentage).toBe(80);
    expect(calculateGrade(withMissing, cfg()).categories[0]!.excused).toBe(1);
  });
  it('ignores items with zero maximum points instead of dividing by zero', () => {
    const r = calculateGrade([item('bad', 'hw', 5, 0), item('ok', 'hw', 50)], cfg());
    expect(r.percentage).toBe(50);
  });
  it('supports extra credit above 100%', () => {
    expect(calculateGrade([item('a', 'hw', 105, 100)], cfg()).percentage).toBe(105);
  });
  it('treats work with no category separately when categories are configured', () => {
    const r = calculateGrade([item('a', 'hw', 100), item('orphan', null, 0)], cfg());
    expect(r.percentage).toBe(100);
    expect(r.uncategorizedItems).toBe(1);
  });
  it('falls back to a single 100% bucket when a subject has no categories', () => {
    const r = calculateGrade([item('a', null, 50), item('b', null, 100)], cfg({ categories: [] }));
    expect(r.percentage).toBe(75);
  });
  it('honours the configured rounding mode and precision', () => {
    const data = [item('a', 'hw', 2, 3)]; // 66.666…
    expect(calculateGrade(data, cfg({ roundingPrecision: 0 })).percentage).toBe(67);
    expect(
      calculateGrade(data, cfg({ roundingPrecision: 1, roundingMode: 'floor' })).percentage,
    ).toBe(66.6);
    expect(calculateGrade(data, cfg({ roundingPrecision: 3 })).percentage).toBe(66.667);
  });
});

describe('category methods', () => {
  const hw = cats[0]!;
  const data = [item('a', 'hw', 5, 10), item('b', 'hw', 90, 100)];
  it('total_points pools points: (5+90)/(10+100)', () => {
    expect(calculateCategory(data, hw, { calcMethod: 'total_points' }).percent).toBeCloseTo(
      86.3636,
      3,
    );
  });
  it('average_percent averages percentages: (50+90)/2', () => {
    expect(calculateCategory(data, hw, { calcMethod: 'average_percent' }).percent).toBe(70);
  });
  it('applies item weights inside the category', () => {
    const weighted = [
      item('a', 'hw', 50, 100, 'graded', 1),
      item('b', 'hw', 100, 100, 'graded', 3),
    ];
    expect(calculateCategory(weighted, hw, { calcMethod: 'average_percent' }).percent).toBe(87.5);
    expect(calculateCategory(weighted, hw, { calcMethod: 'total_points' }).percent).toBe(87.5);
  });
  it('drops the lowest scores but always keeps at least one item', () => {
    const c = { ...hw, dropLowest: 1 };
    const d = [item('a', 'hw', 40), item('b', 'hw', 80), item('c', 'hw', 100)];
    const r = calculateCategory(d, c, { calcMethod: 'average_percent' });
    expect(r.percent).toBe(90);
    expect(r.dropped).toBe(1);
    const single = calculateCategory(
      [item('a', 'hw', 40)],
      { ...hw, dropLowest: 3 },
      { calcMethod: 'average_percent' },
    );
    expect(single.percent).toBe(40);
    expect(single.dropped).toBe(0);
  });
});

describe('letterFor', () => {
  const scale: ScaleLevel[] = [
    { label: 'A', minPercent: 90, gpaPoints: 4, isPassing: true },
    { label: 'B', minPercent: 80, gpaPoints: 3, isPassing: true },
    { label: 'F', minPercent: 0, gpaPoints: 0, isPassing: false },
  ];
  it('picks the highest level reached, with inclusive boundaries', () => {
    expect(letterFor(90, scale)?.label).toBe('A');
    expect(letterFor(89.99, scale)?.label).toBe('B');
    expect(letterFor(0, scale)?.label).toBe('F');
    expect(letterFor(-5, scale)?.label).toBe('F');
    expect(letterFor(null, scale)).toBeNull();
    expect(letterFor(50, [])).toBeNull();
  });
  it('tolerates unsorted scales', () => {
    expect(letterFor(85, [scale[2]!, scale[0]!, scale[1]!])?.label).toBe('B');
  });
});

describe('statistics helpers', () => {
  it('computes mean and median ignoring nulls', () => {
    expect(mean([1, 2, null, 3])).toBe(2);
    expect(mean([])).toBeNull();
    expect(median([5, 1, 3])).toBe(3);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([null])).toBeNull();
  });
});

describe('diffTermGrades (recalculation preview)', () => {
  it('flags new, changed and unchanged students', () => {
    const diff = diffTermGrades(
      [
        { studentId: 'a', percentage: 80, letter: 'B-' },
        { studentId: 'b', percentage: 70, letter: 'C-' },
      ],
      [
        { studentId: 'a', percentage: 82.5, letter: 'B' },
        { studentId: 'b', percentage: 70, letter: 'C-' },
        { studentId: 'c', percentage: 60, letter: 'D-' },
      ],
    );
    expect(diff.map((d) => d.kind)).toEqual(['changed', 'unchanged', 'new']);
    expect(diff[0]!.delta).toBe(2.5);
    expect(diff[2]!.before).toBeNull();
  });
});
