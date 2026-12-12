import type { GradeRow } from "../gpa-scales";
import { assessmentPercent, gradeCourse, isFullyGraded, withPlaceholders } from "./engine";
import type { Assessment, CourseResult, GradingCourse } from "./types";

export type Needed =
  /** Even 0% on what's left reaches the target. */
  | { status: "secured"; score: 0 }
  /** Lowest score (0–100) on what's left that reaches the target. */
  | { status: "reachable"; score: number }
  /** Not even 100% on what's left reaches the target. */
  | { status: "unreachable"; score: null }
  /** Nothing left to grade; `met` says whether the target is already reached. */
  | { status: "nothing_remaining"; score: null; met: boolean };

/** Float slack when comparing a projected grade with its target. */
const EPSILON = 1e-9;
const ITERATIONS = 60;

/** Grade used against targets: a failed course counts as 0. */
function effectiveGrade(r: CourseResult): number {
  return r.failsCourse ? 0 : (r.grade ?? 0);
}

/** Course result if each ungraded item scored `fill(item)` percent (null leaves it ungraded). */
export function project(
  course: GradingCourse,
  fill: (a: Assessment) => number | null,
): CourseResult {
  const full = withPlaceholders(course);
  return gradeCourse({
    ...full,
    assessments: full.assessments.map((a) => {
      if (assessmentPercent(a) !== null) return a;
      const pct = fill(a);
      return pct === null ? a : { ...a, earned: pct, possible: 100 };
    }),
  });
}

/**
 * Smallest s in [0, 100] with f(s) >= target.
 *
 * Projected grades never go down when a remaining score goes up (drops keep the
 * best scores, the best scheme is a max, and a final-exam cap only lifts), so
 * f is monotone and bisection finds the exact threshold, including the jump
 * where a final crosses its minimum.
 */
function solve(f: (s: number) => number, target: number): Needed {
  if (f(0) >= target - EPSILON) return { status: "secured", score: 0 };
  if (f(100) < target - EPSILON) return { status: "unreachable", score: null };
  let lo = 0;
  let hi = 100;
  for (let i = 0; i < ITERATIONS; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) >= target - EPSILON) hi = mid;
    else lo = mid;
  }
  return { status: "reachable", score: hi };
}

function hasUngraded(course: GradingCourse, which: (a: Assessment) => boolean): boolean {
  return withPlaceholders(course).assessments.some((a) => which(a) && assessmentPercent(a) === null);
}

/** Average needed on all remaining work to finish at `target` percent. */
export function neededOnRemaining(course: GradingCourse, target: number): Needed {
  if (isFullyGraded(course)) {
    return { status: "nothing_remaining", score: null, met: effectiveGrade(gradeCourse(course)) >= target - EPSILON };
  }
  return solve((s) => effectiveGrade(project(course, () => s)), target);
}

/**
 * Score needed on the final to finish at `target`, assuming `assumption` percent
 * on the other remaining work (default: the current grade).
 *
 * Null if there's no ungraded final, or if no assumption is given and nothing is
 * graded yet while other work remains: there's no current grade to assume.
 */
export function neededOnFinal(course: GradingCourse, target: number, assumption?: number): Needed | null {
  const finalId = course.finalCategoryId;
  if (!finalId) return null;
  const isFinal = (a: Assessment) => a.categoryId === finalId;
  if (!hasUngraded(course, isFinal)) return null;

  const others = assumption ?? gradeCourse(course).grade;
  // Projecting the other work at 0% would put every target out of reach.
  if (others === null && hasUngraded(course, (a) => !isFinal(a))) return null;
  return solve((s) => effectiveGrade(project(course, (a) => (isFinal(a) ? s : others))), target);
}

/** Highest grade still possible: 100% on everything remaining. */
export function maxPossibleGrade(course: GradingCourse): number {
  return effectiveGrade(project(course, () => 100));
}

export type SchemeAhead = {
  name: string;
  /** Final grade under this scheme if everything left scores the current grade. */
  grade: number;
  /** The same projection under the scheme the current grade uses. */
  inUseGrade: number;
};

/**
 * The alternative scheme set to count at the end, if everything left scored
 * the current grade, when that isn't the scheme the current grade uses. Null
 * with a single scheme, before anything is graded, or once everything is.
 */
export function schemeAhead(course: GradingCourse): SchemeAhead | null {
  const schemes = course.schemes ?? [];
  const now = gradeCourse(course);
  if (schemes.length < 2 || now.fullyGraded || now.grade === null) return null;

  const current = now.grade;
  const at = (id: string) =>
    effectiveGrade(project({ ...course, schemes: schemes.filter((s) => s.id === id) }, () => current));
  const inUseGrade = at(now.scheme.schemeId);
  let ahead: SchemeAhead | null = null;
  for (const s of schemes) {
    const grade = at(s.id);
    if (grade > (ahead?.grade ?? inUseGrade) + EPSILON) ahead = { name: s.name, grade, inUseGrade };
  }
  return ahead;
}

export type LetterTarget = {
  letter: string;
  minPercent: number;
  onRemaining: Needed;
  onFinal: Needed | null;
};

/** What's needed for every passing letter on the scale, best letter first. */
export function neededByLetter(course: GradingCourse, scale: GradeRow[], assumption?: number): LetterTarget[] {
  return [...scale]
    .filter((row) => row.minPercent > 0)
    .sort((a, b) => b.minPercent - a.minPercent)
    .map((row) => ({
      letter: row.letter,
      minPercent: row.minPercent,
      onRemaining: neededOnRemaining(course, row.minPercent),
      onFinal: neededOnFinal(course, row.minPercent, assumption),
    }));
}
