import type { Course, CourseGrading, GradeItem } from "../types";
import { gradeCourse } from "./engine";
import { schemeAhead, type SchemeAhead } from "./solver";
import type { CourseResult, GradingCourse } from "./types";

/** The weights set on categories and items, as a scheme of their own. */
export const CATEGORY_WEIGHTS = { id: "category-weights", name: "Weights as listed", weights: {} };

export function emptyGrading(): CourseGrading {
  return { categories: [], schemes: [], finalCategoryId: null, finalExamRule: null, bonusPoints: 0 };
}

/** An item with no category, or one whose category no longer exists, is weighted on its own. */
export function isStandalone(item: GradeItem, grading: CourseGrading): boolean {
  return item.categoryId === null || !grading.categories.some((c) => c.id === item.categoryId);
}

/**
 * Drops scheme weights and the final-exam pointer that refer to categories or
 * items that no longer exist, so a deletion never leaves a course that fails
 * validation on every save.
 */
export function pruneGrading(grading: CourseGrading, items: GradeItem[]): CourseGrading {
  const ids = new Set([...grading.categories.map((c) => c.id), ...items.map((i) => i.id)]);
  return {
    ...grading,
    schemes: grading.schemes.map((s) => ({
      ...s,
      weights: Object.fromEntries(Object.entries(s.weights).filter(([id]) => ids.has(id))),
    })),
    finalCategoryId:
      grading.finalCategoryId !== null && ids.has(grading.finalCategoryId) ? grading.finalCategoryId : null,
  };
}

/**
 * The grading engine's view of a course.
 *
 * Each uncategorized item becomes a one-item category with the item's own
 * weight, under the item's id. Courses entered before categories existed
 * therefore grade exactly as before, and a scheme or final-exam rule can
 * refer to a single item the same way it refers to a category.
 */
export function toGradingCourse(course: Pick<Course, "grading" | "items">): GradingCourse {
  const { grading, items } = course;
  const standalone = items.filter((i) => isStandalone(i, grading));
  const standaloneIds = new Set(standalone.map((i) => i.id));

  return {
    categories: [
      ...grading.categories,
      ...standalone.map((i) => ({ id: i.id, name: i.name, weight: i.weight })),
    ],
    assessments: items.map((i) => ({
      id: i.id,
      categoryId: standaloneIds.has(i.id) ? i.id : (i.categoryId as string),
      name: i.name,
      dueDate: i.dueDate,
      earned: i.score,
      possible: i.possible,
    })),
    // Alternative schemes compete with the weights set on categories and items.
    schemes: grading.schemes.length > 0 ? [CATEGORY_WEIGHTS, ...grading.schemes] : [],
    finalCategoryId: grading.finalCategoryId,
    finalExamRule: grading.finalExamRule,
    bonusPoints: grading.bonusPoints,
  };
}

export function gradeCourseModel(course: Pick<Course, "grading" | "items">): CourseResult {
  return gradeCourse(toGradingCourse(course));
}

export function schemeAheadModel(course: Pick<Course, "grading" | "items">): SchemeAhead | null {
  return schemeAhead(toGradingCourse(course));
}
