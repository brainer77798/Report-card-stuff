import {
  calculateGrade,
  letterFor,
  type CalcMethod,
  type CategoryResult,
  type GradeConfig,
  type GradeItem,
  type ResultStatus,
  type RoundingMode,
  type ScaleLevel,
} from '@/lib/calculations/grading';

/**
 * Computes term grades for a whole class from raw results. Used by the server when publishing and by the
 * gradebook preview, so both always show the same numbers.
 *
 * Rules (see docs/architecture.md):
 * - Only published assignments in the term count (drafts and archived work never affect a grade).
 * - No result row yet ⇒ the item is ungraded and excluded (it does not count as zero).
 * - Result status "missing" counts as zero when `missingAsZero` is true; "excused" and "pending" are excluded.
 * - Category weights are renormalised across categories that have counted work (see calculateGrade).
 * - Rounding happens once, at the end, with the class's configured mode and precision.
 */

export interface TermAssignment {
  id: string;
  categoryId: string | null;
  maxPoints: number;
  weight: number;
}

export interface TermResult {
  assignmentId: string;
  studentId: string;
  score: number | null;
  status: ResultStatus;
}

export interface TermComputeInput {
  calcMethod: CalcMethod;
  roundingMode: RoundingMode;
  roundingPrecision: number;
  categories: { id: string; name: string; weight: number; dropLowest?: number }[];
  assignments: TermAssignment[];
  results: TermResult[];
  students: string[];
  scale: ScaleLevel[];
  missingAsZero?: boolean;
}

export interface StudentTermGrade {
  studentId: string;
  percentage: number | null;
  letter: string | null;
  gpaPoints: number | null;
  breakdown: CategoryResult[];
  countedItems: number;
}

export function resultKey(assignmentId: string, studentId: string) {
  return `${assignmentId}|${studentId}`;
}

export function computeTermGrades(input: TermComputeInput): StudentTermGrade[] {
  const resultByKey = new Map(
    input.results.map((r) => [resultKey(r.assignmentId, r.studentId), r]),
  );
  const config: GradeConfig = {
    calcMethod: input.calcMethod,
    roundingMode: input.roundingMode,
    roundingPrecision: input.roundingPrecision,
    categories: input.categories.map((c) => ({
      id: c.id,
      name: c.name,
      weight: c.weight,
      dropLowest: c.dropLowest ?? 0,
    })),
    missingAsZero: input.missingAsZero ?? true,
  };

  return input.students.map((studentId) => {
    const items: GradeItem[] = input.assignments.map((a) => {
      const r = resultByKey.get(resultKey(a.id, studentId));
      return {
        id: a.id,
        categoryId: a.categoryId,
        score: r?.score ?? null,
        maxPoints: a.maxPoints,
        weight: a.weight,
        status: r ? r.status : 'pending',
      };
    });
    const grade = calculateGrade(items, config);
    const level = letterFor(grade.percentage, input.scale);
    return {
      studentId,
      percentage: grade.percentage,
      letter: level?.label ?? null,
      gpaPoints: level?.gpaPoints ?? null,
      breakdown: grade.categories,
      countedItems: grade.countedItems,
    };
  });
}
