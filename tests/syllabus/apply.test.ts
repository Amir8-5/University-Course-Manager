import { describe, expect, it } from "vitest";
import { applyImport, importProblem } from "@/lib/syllabus/apply";
import type { ExtractedComponent, Extraction } from "@/lib/syllabus/schema";
import { toCourseImport } from "@/lib/syllabus/to-course";
import { CourseSchema } from "@/lib/validation";
import { makeCourse, makeItem } from "../fixtures";

function component(fields: Partial<ExtractedComponent> & Pick<ExtractedComponent, "name" | "weight">): ExtractedComponent {
  return { kind: "assignment", count: 1, dropLowest: 0, weightsByRank: null, items: [], ...fields };
}

/** CSC311-style: drops, weights by rank, a capping final and a heavier-final weighting. */
const syllabus: Extraction = {
  components: [
    component({ name: "Weekly preparation", weight: 30, count: 11, dropLowest: 3 }),
    component({ name: "Term tests", kind: "test", weight: 30, count: 2, weightsByRank: [20, 10] }),
    component({ name: "Final exam", kind: "test", weight: 40 }),
  ],
  finalExam: { component: "Final exam", minimumPercent: 40, belowMinimum: "cap", capPercent: 47 },
  alternativeWeightings: [{ name: "Heavier final", weights: [{ component: "Final exam", weight: 50 }, { component: "Term tests", weight: 20 }] }],
  notes: [],
};

/** A course that already has items, a category, a final-exam rule, a weighting and bonus points. */
function existingCourse() {
  const labs = { id: crypto.randomUUID(), name: "Labs", weight: 20 };
  const midterm = makeItem({ kind: "test", name: "Midterm", weight: 30, score: 80 });
  const final = makeItem({ kind: "test", name: "Final", weight: 50 });
  return makeCourse({
    items: [makeItem({ name: "Lab 1", categoryId: labs.id, score: 90 }), midterm, final],
    grading: {
      categories: [labs],
      schemes: [{ id: crypto.randomUUID(), name: "Final-heavy", weights: { [final.id]: 60, [midterm.id]: 20 } }],
      finalCategoryId: final.id,
      finalExamRule: { minPercent: 50, capPercent: null },
      bonusPoints: 2,
    },
  });
}

describe("applyImport", () => {
  it("replace: swaps the course's grading for the syllabus's, keeping its bonus points", () => {
    const course = existingCourse();
    const imp = toCourseImport(syllabus);

    const result = { ...course, ...applyImport(course, imp, "replace") };

    expect(result.items).toEqual(imp.items);
    expect(result.grading.categories.map((c) => c.name)).toEqual(["Weekly preparation", "Term tests"]);
    expect(result.grading.schemes.map((s) => s.name)).toEqual(["Heavier final"]);
    expect(result.grading.finalCategoryId).toBe(imp.finalCategoryId);
    expect(result.grading.finalExamRule).toEqual({ minPercent: 40, capPercent: 47 });
    expect(result.grading.bonusPoints).toBe(2);
    expect(CourseSchema.safeParse(result).success).toBe(true);
  });

  it("append: adds the syllabus's components and keeps the course's own final rule and weightings", () => {
    const course = existingCourse();
    const imp = toCourseImport(syllabus);

    const result = { ...course, ...applyImport(course, imp, "append") };

    expect(result.items).toHaveLength(course.items.length + imp.items.length);
    expect(result.items.slice(0, 3)).toEqual(course.items); // scores kept
    expect(result.grading.categories.map((c) => c.name)).toEqual(["Labs", "Weekly preparation", "Term tests"]);
    expect(result.grading.schemes).toEqual(course.grading.schemes);
    expect(result.grading.finalCategoryId).toBe(course.grading.finalCategoryId);
    expect(result.grading.finalExamRule).toEqual({ minPercent: 50, capPercent: null });
    expect(CourseSchema.safeParse(result).success).toBe(true);
  });

  it("append: takes the syllabus's final rule and weightings when the course has none", () => {
    const course = makeCourse({ items: [makeItem({ name: "Participation", weight: 5, score: 100 })] });
    const imp = toCourseImport(syllabus);

    const { grading } = applyImport(course, imp, "append");

    expect(grading.finalCategoryId).toBe(imp.finalCategoryId);
    expect(grading.finalExamRule).toEqual({ minPercent: 40, capPercent: 47 });
    expect(grading.schemes).toEqual(imp.schemes);
  });
});

describe("importProblem", () => {
  it("accepts imports the server would take", () => {
    expect(importProblem(existingCourse(), toCourseImport(syllabus), "append")).toBeNull();
  });

  it("refuses more items or categories than a course can hold", () => {
    // 13 groups of 40 items: 520 items.
    const big = toCourseImport({
      ...syllabus,
      components: Array.from({ length: 13 }, (_, i) => component({ name: `Group ${i + 1}`, weight: 5, count: 40 })),
    });
    expect(importProblem(makeCourse(), big, "replace")).toBe(
      "A course can have at most 500 items, and this import would make 520.",
    );

    const crowded = makeCourse({
      grading: {
        ...makeCourse().grading,
        categories: Array.from({ length: 99 }, (_, i) => ({ id: crypto.randomUUID(), name: `C${i}`, weight: 1 })),
      },
    });
    const imp = toCourseImport(syllabus); // 2 categories
    expect(importProblem(crowded, imp, "append")).toBe(
      "A course can have at most 100 categories, and this import would make 101.",
    );
    expect(importProblem(crowded, imp, "replace")).toBeNull();
  });
});
