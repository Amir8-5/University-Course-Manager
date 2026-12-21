import type { Course } from "./types";
import type { GpaScaleType, GradeRow, PriorRecord } from "./gpa-scales";
import {
  DEFAULT_4_SCALE,
  isPercentageScale,
  percentToGpaPointsFromScale,
  percentToLetterFromScale,
} from "./gpa-scales";
import { gradeCourseModel } from "./grading/course";
import { termSummary } from "./grading/term";

export type AcademicSummary = {
  credits: number;
  gpa: number | null;
  averagePercent: number | null;
  cumulativeCredits: number;
  cumulativeGpa: number | null;
};

/**
 * Grade on the work graded so far: categories, drops, the scheme in use, bonus
 * and final-exam cap included. Null until something is graded.
 */
export function currentGradePercent(course: Pick<Course, "grading" | "items">): number | null {
  return gradeCourseModel(course).grade;
}

/** Final or computed course percentage for GPA and display. Null for planned courses. */
export function getCourseGradePercent(course: Course): number | null {
  if (course.status === "planned") return null;
  if (course.status === "completed") {
    if (course.finalPercent === null || Number.isNaN(course.finalPercent)) {
      return null;
    }
    return Math.min(100, Math.max(0, course.finalPercent));
  }
  return currentGradePercent(course);
}

/** An in-progress course whose final is below a minimum that fails the course outright. */
export function courseIsFailing(course: Course): boolean {
  return course.status === "in_progress" && gradeCourseModel(course).failsCourse;
}

/** Specific grading scale from percentage (0–100). */
export function percentToGpaPoints(
  percent: number,
  grades: GradeRow[] = DEFAULT_4_SCALE,
): number {
  return percentToGpaPointsFromScale(percent, grades);
}

export function percentToLetterGrade(
  percent: number,
  grades: GradeRow[] = DEFAULT_4_SCALE,
): string {
  return percentToLetterFromScale(percent, grades);
}

/** Term and optional cumulative summary, handling the 100% percentage scale. */
export function academicSummary(
  courses: Course[],
  grades: GradeRow[] = DEFAULT_4_SCALE,
  options?: { prior?: PriorRecord | null; scaleType?: GpaScaleType },
): AcademicSummary {
  const prior = options?.prior ?? null;
  const percentage = options?.scaleType ? isPercentageScale(options.scaleType) : false;

  const summary = termSummary(
    courses.map((c) => ({
      credits: c.creditHours,
      grade: getCourseGradePercent(c),
      passFail: c.passFail,
      failsCourse: courseIsFailing(c),
    })),
    grades,
    prior ?? undefined,
  );

  if (percentage) {
    const termWeighted =
      summary.averagePercent !== null ? summary.averagePercent * summary.credits : 0;
    const cumulativeCredits = (prior?.credits ?? 0) + summary.credits;
    const cumulativeGpa = prior
      ? cumulativeCredits > 0
        ? (prior.gpa * prior.credits + termWeighted) / cumulativeCredits
        : null
      : summary.averagePercent;

    return {
      credits: summary.credits,
      gpa: summary.averagePercent,
      averagePercent: summary.averagePercent,
      cumulativeCredits,
      cumulativeGpa,
    };
  }

  return {
    credits: summary.credits,
    gpa: summary.gpa,
    averagePercent: summary.averagePercent,
    cumulativeCredits: summary.cumulative ? summary.cumulative.credits : summary.credits,
    cumulativeGpa: summary.cumulative ? summary.cumulative.gpa : summary.gpa,
  };
}

/** Credit-weighted GPA over graded courses with credits, leaving out pass/fail and planned courses. */
export function gpaFromCourses(
  courses: Course[],
  grades: GradeRow[] = DEFAULT_4_SCALE,
  scaleType?: GpaScaleType,
): number | null {
  return academicSummary(courses, grades, { scaleType }).gpa;
}
