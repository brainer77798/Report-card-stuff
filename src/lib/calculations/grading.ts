/**
 * Gradebook calculation engine — pure functions, no I/O, fully unit-tested.
 *
 * Rules (documented in docs/architecture.md):
 *  - `excused` and `pending` (not yet graded) results are excluded from both numerator and denominator.
 *  - `missing` counts as zero unless `missingAsZero` is false.
 *  - Within a category: `total_points` = Σ(score·w) / Σ(max·w); `average_percent` = Σ(pct·w) / Σ(w), w = item weight.
 *  - `dropLowest` removes the N lowest percentages of a category (never the last remaining item).
 *  - Category weights are renormalised across categories that actually have counted work, so a partially-graded
 *    term is accurate to date instead of being dragged down by empty categories.
 *  - Rounding is applied once, to the final value, using decimal-safe scaling (1.005 → 1.01 under half_up).
 */

export type RoundingMode = 'half_up' | 'half_even' | 'floor' | 'ceil';
export type CalcMethod = 'total_points' | 'average_percent';
export type ResultStatus = 'pending' | 'graded' | 'missing' | 'excused';

export interface CategoryConfig {
  id: string;
  name: string;
  /** Percentage weight, 0–100. */
  weight: number;
  dropLowest?: number;
}

export interface GradeItem {
  id: string;
  categoryId: string | null;
  score: number | null;
  maxPoints: number;
  /** Relative weight inside its category. Defaults to 1. */
  weight?: number;
  status: ResultStatus;
}

export interface GradeConfig {
  calcMethod: CalcMethod;
  roundingMode: RoundingMode;
  roundingPrecision: number;
  categories: CategoryConfig[];
  missingAsZero?: boolean;
}

export interface CategoryResult {
  categoryId: string;
  name: string;
  weight: number;
  /** Weight after renormalising across categories with counted work (0 when the category has none). */
  effectiveWeight: number;
  percent: number | null;
  counted: number;
  excused: number;
  dropped: number;
  earned: number;
  possible: number;
}

export interface GradeResult {
  percentage: number | null;
  rawPercentage: number | null;
  categories: CategoryResult[];
  countedItems: number;
  /** Items that have no category while categories are configured; reported but not weighted. */
  uncategorizedItems: number;
}

export interface ScaleLevel {
  label: string;
  minPercent: number;
  gpaPoints: number | null;
  isPassing: boolean;
}

const EPS = 1e-9;

function shift(value: number, exp: number): number {
  const [mantissa = '0', e = '0'] = String(value).split('e');
  return Number(`${mantissa}e${Number(e) + exp}`);
}

export function roundTo(value: number, precision: number, mode: RoundingMode = 'half_up'): number {
  if (!Number.isFinite(value)) return value;
  const p = Math.max(0, Math.min(6, Math.trunc(precision)));
  const scaled = shift(value, p);
  let r: number;
  switch (mode) {
    case 'floor':
      r = Math.floor(scaled + EPS);
      break;
    case 'ceil':
      r = Math.ceil(scaled - EPS);
      break;
    case 'half_even': {
      const f = Math.floor(scaled);
      const diff = scaled - f;
      r = Math.abs(diff - 0.5) < EPS ? (f % 2 === 0 ? f : f + 1) : Math.round(scaled);
      break;
    }
    default:
      r = Math.sign(scaled) * Math.round(Math.abs(scaled));
  }
  const out = shift(r, -p);
  return Object.is(out, -0) ? 0 : out;
}

export function percentage(score: number | null | undefined, max: number): number | null {
  if (score === null || score === undefined || !(max > 0)) return null;
  return (score / max) * 100;
}

/** Category weights must total 100 (±0.01) to be saved. */
export function weightsTotal(categories: Pick<CategoryConfig, 'weight'>[]): number {
  return roundTo(
    categories.reduce((sum, c) => sum + c.weight, 0),
    2,
  );
}
export function weightsValid(categories: Pick<CategoryConfig, 'weight'>[]): boolean {
  return categories.length > 0 && Math.abs(weightsTotal(categories) - 100) <= 0.01;
}

interface Counted {
  score: number;
  max: number;
  w: number;
  pct: number;
}

function countable(item: GradeItem, missingAsZero: boolean): Counted | 'excused' | null {
  if (item.status === 'excused') return 'excused';
  if (!(item.maxPoints > 0)) return null;
  const w = item.weight && item.weight > 0 ? item.weight : 1;
  if (item.status === 'graded' && item.score !== null && Number.isFinite(item.score)) {
    return { score: item.score, max: item.maxPoints, w, pct: (item.score / item.maxPoints) * 100 };
  }
  if (item.status === 'missing' && missingAsZero)
    return { score: 0, max: item.maxPoints, w, pct: 0 };
  return null;
}

export function calculateCategory(
  items: GradeItem[],
  category: CategoryConfig,
  config: Pick<GradeConfig, 'calcMethod' | 'missingAsZero'>,
) {
  let excused = 0;
  const counted: Counted[] = [];
  for (const item of items) {
    const c = countable(item, config.missingAsZero ?? true);
    if (c === 'excused') excused++;
    else if (c) counted.push(c);
  }
  let dropped = 0;
  let kept = counted;
  const drop = Math.max(0, category.dropLowest ?? 0);
  if (drop > 0 && counted.length > 1) {
    dropped = Math.min(drop, counted.length - 1);
    kept = [...counted].sort((a, b) => a.pct - b.pct).slice(dropped);
  }
  if (kept.length === 0)
    return { percent: null as number | null, counted: 0, excused, dropped, earned: 0, possible: 0 };
  let percent: number;
  let earned = 0;
  let possible = 0;
  if (config.calcMethod === 'total_points') {
    for (const c of kept) {
      earned += c.score * c.w;
      possible += c.max * c.w;
    }
    percent = possible > 0 ? (earned / possible) * 100 : 0;
  } else {
    let wsum = 0;
    let acc = 0;
    for (const c of kept) {
      acc += c.pct * c.w;
      wsum += c.w;
      earned += c.score;
      possible += c.max;
    }
    percent = wsum > 0 ? acc / wsum : 0;
  }
  return { percent, counted: kept.length, excused, dropped, earned, possible };
}

export function calculateGrade(items: GradeItem[], config: GradeConfig): GradeResult {
  const rp = config.roundingPrecision;
  const cats = config.categories;

  // No categories configured: treat everything as a single 100% category.
  if (cats.length === 0) {
    const single = calculateCategory(items, { id: '_all', name: 'All work', weight: 100 }, config);
    const raw = single.percent;
    return {
      percentage: raw === null ? null : roundTo(raw, rp, config.roundingMode),
      rawPercentage: raw,
      categories: [
        {
          categoryId: '_all',
          name: 'All work',
          weight: 100,
          effectiveWeight: raw === null ? 0 : 100,
          ...single,
          percent: raw,
        },
      ],
      countedItems: single.counted,
      uncategorizedItems: 0,
    };
  }

  const byCat = new Map<string, GradeItem[]>();
  let uncategorized = 0;
  for (const item of items) {
    if (item.categoryId && cats.some((c) => c.id === item.categoryId)) {
      const list = byCat.get(item.categoryId) ?? [];
      list.push(item);
      byCat.set(item.categoryId, list);
    } else if (item.status !== 'pending') uncategorized++;
  }

  const results = cats.map((c) => ({
    cat: c,
    calc: calculateCategory(byCat.get(c.id) ?? [], c, config),
  }));
  const participating = results.filter((r) => r.calc.counted > 0 && r.cat.weight > 0);
  const totalWeight = participating.reduce((s, r) => s + r.cat.weight, 0);

  let raw: number | null = null;
  if (totalWeight > 0)
    raw = participating.reduce((s, r) => s + (r.calc.percent! * r.cat.weight) / totalWeight, 0);

  return {
    percentage: raw === null ? null : roundTo(raw, rp, config.roundingMode),
    rawPercentage: raw,
    categories: results.map(({ cat, calc }) => ({
      categoryId: cat.id,
      name: cat.name,
      weight: cat.weight,
      effectiveWeight:
        calc.counted > 0 && cat.weight > 0 && totalWeight > 0
          ? roundTo((cat.weight / totalWeight) * 100, 2)
          : 0,
      percent: calc.percent === null ? null : roundTo(calc.percent, rp, config.roundingMode),
      counted: calc.counted,
      excused: calc.excused,
      dropped: calc.dropped,
      earned: calc.earned,
      possible: calc.possible,
    })),
    countedItems: participating.reduce((s, r) => s + r.calc.counted, 0),
    uncategorizedItems: uncategorized,
  };
}

/** Maps a percentage to a scale level. Uses the lowest level as a floor so no value is left ungraded. */
export function letterFor(percent: number | null, scale: ScaleLevel[]): ScaleLevel | null {
  if (percent === null || scale.length === 0) return null;
  const sorted = [...scale].sort((a, b) => b.minPercent - a.minPercent);
  return sorted.find((l) => percent + EPS >= l.minPercent) ?? sorted[sorted.length - 1]!;
}

export function mean(values: (number | null | undefined)[]): number | null {
  const v = values.filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

export function median(values: (number | null | undefined)[]): number | null {
  const v = values
    .filter((x): x is number => typeof x === 'number' && Number.isFinite(x))
    .sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2;
}

export interface TermGradeSnapshot {
  studentId: string;
  percentage: number | null;
  letter: string | null;
}

export interface TermGradeChange {
  studentId: string;
  before: { percentage: number | null; letter: string | null } | null;
  after: { percentage: number | null; letter: string | null };
  kind: 'new' | 'changed' | 'unchanged';
  delta: number | null;
}

/** Recalculation preview: compares live calculations with what students currently see. */
export function diffTermGrades(
  published: TermGradeSnapshot[],
  live: TermGradeSnapshot[],
): TermGradeChange[] {
  const before = new Map(published.map((p) => [p.studentId, p]));
  return live.map((l) => {
    const b = before.get(l.studentId) ?? null;
    const after = { percentage: l.percentage, letter: l.letter };
    if (!b) return { studentId: l.studentId, before: null, after, kind: 'new', delta: null };
    const same = b.percentage === l.percentage && b.letter === l.letter;
    const delta =
      b.percentage !== null && l.percentage !== null
        ? roundTo(l.percentage - b.percentage, 3)
        : null;
    return {
      studentId: l.studentId,
      before: { percentage: b.percentage, letter: b.letter },
      after,
      kind: same ? 'unchanged' : 'changed',
      delta,
    };
  });
}
