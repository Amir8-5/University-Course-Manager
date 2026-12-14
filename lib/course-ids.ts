import type { Course } from "./types";

/**
 * A copy of a course with new ids for the course, its categories, schemes and items,
 * and every reference to them (an item's category, the final category, scheme weights)
 * pointed at the new ids.
 */
export function withFreshIds(course: Course, newId: (oldId: string) => string): Course {
  const ids = new Map<string, string>();
  const id = (old: string) => {
    let next = ids.get(old);
    if (next === undefined) {
      next = newId(old);
      ids.set(old, next);
    }
    return next;
  };

  return {
    ...course,
    id: id(course.id),
    items: course.items.map((item) => ({
      ...item,
      id: id(item.id),
      categoryId: item.categoryId === null ? null : id(item.categoryId),
    })),
    grading: {
      ...course.grading,
      categories: course.grading.categories.map((c) => ({ ...c, id: id(c.id) })),
      finalCategoryId: course.grading.finalCategoryId === null ? null : id(course.grading.finalCategoryId),
      schemes: course.grading.schemes.map((s) => ({
        ...s,
        id: id(s.id),
        weights: Object.fromEntries(Object.entries(s.weights).map(([key, w]) => [id(key), w])),
      })),
    },
  };
}
