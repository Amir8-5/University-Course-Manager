import { pruneGrading } from "../grading/course";
import type { Course, CourseGrading, GradeItem } from "../types";
import type { CourseImport } from "./to-course";

export type ImportMode = "append" | "replace";

/** What the server accepts for one course (`CourseSchema` in lib/validation.ts). */
export const COURSE_LIMITS = { items: 500, categories: 100 };

/** Why an import can't go into the course, or null if it can. */
export function importProblem(course: Pick<Course, "items" | "grading">, imp: CourseImport, mode: ImportMode): string | null {
  const keep = mode === "append";
  const items = imp.items.length + (keep ? course.items.length : 0);
  const categories = imp.categories.length + (keep ? course.grading.categories.length : 0);
  if (items > COURSE_LIMITS.items) {
    return `A course can have at most ${COURSE_LIMITS.items} items, and this import would make ${items}.`;
  }
  if (categories > COURSE_LIMITS.categories) {
    return `A course can have at most ${COURSE_LIMITS.categories} categories, and this import would make ${categories}.`;
  }
  return null;
}

/**
 * A course's items and grading after an import.
 *
 * "replace" swaps the course's items, categories and rules for the import's,
 * keeping only its bonus points, which syllabi rarely state as a number.
 * "append" adds the import's categories and items. The course keeps its own
 * final exam, rule and alternative weightings if it has them, and takes the
 * import's otherwise. Imported weightings only name imported components, and
 * components a weighting doesn't name keep their listed weight, so they stay
 * correct next to the existing items.
 */
export function applyImport(
  course: Pick<Course, "items" | "grading">,
  imp: CourseImport,
  mode: ImportMode,
): { items: GradeItem[]; grading: CourseGrading } {
  const current = course.grading;
  if (mode === "replace") {
    const grading: CourseGrading = {
      categories: imp.categories,
      schemes: imp.schemes,
      finalCategoryId: imp.finalCategoryId,
      finalExamRule: imp.finalExamRule,
      bonusPoints: current.bonusPoints,
    };
    return { items: imp.items, grading: pruneGrading(grading, imp.items) };
  }

  const items = [...course.items, ...imp.items];
  const keepFinal = current.finalCategoryId !== null;
  const grading: CourseGrading = {
    categories: [...current.categories, ...imp.categories],
    schemes: current.schemes.length > 0 ? current.schemes : imp.schemes,
    finalCategoryId: keepFinal ? current.finalCategoryId : imp.finalCategoryId,
    finalExamRule: keepFinal ? current.finalExamRule : imp.finalExamRule,
    bonusPoints: current.bonusPoints,
  };
  return { items, grading: pruneGrading(grading, items) };
}
