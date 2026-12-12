import type { Course } from "./types";
import type { GradeRow } from "./gpa-scales";
import {
  DEFAULT_4_SCALE,
  percentToGpaPointsFromScale,
  percentToLetterFromScale,
} from "./gpa-scales";
import { gradeCourseModel } from "./grading/course";
import { termSummary } from "./grading/term";

/**
 * Grade on the work graded so far: categories, drops, the scheme in use, bonus
 * and final-exam cap included. Null until something is graded.
 */
export function currentGradePercent(course: Pick<Course, "grading" | "items">): number | null {
  return gradeCourseModel(course).grade;
}

/** Final or computed course percentage for GPA and display. */
export function getCourseGradePercent(course: Course): number | null {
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

/** Credit-weighted GPA over graded courses with credits, leaving out pass/fail courses. */
export function gpaFromCourses(
  courses: Course[],
  grades: GradeRow[] = DEFAULT_4_SCALE,
): number | null {
  return termSummary(
    courses.map((c) => ({
      credits: c.creditHours,
      grade: getCourseGradePercent(c),
      passFail: c.passFail,
      failsCourse: courseIsFailing(c),
    })),
    grades,
  ).gpa;
}
