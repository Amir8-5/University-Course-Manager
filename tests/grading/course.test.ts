import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { currentGradePercent, gpaFromCourses } from "@/lib/grades";
import { pruneGrading, toGradingCourse } from "@/lib/grading/course";
import { CourseSchema } from "@/lib/validation";
import type { GradeItem } from "@/lib/types";
import { makeCourse, makeItem } from "../fixtures";

/** The grade formula the app used before the engine: weighted mean over graded, positively weighted items. */
function legacyAverage(items: GradeItem[]): number | null {
  const graded = items.filter((i) => i.score !== null && i.weight > 0);
  const sumW = graded.reduce((s, i) => s + i.weight, 0);
  if (graded.length === 0 || sumW <= 0) return null;
  return graded.reduce((s, i) => s + (i.score as number) * i.weight, 0) / sumW;
}

describe("courses without categories", () => {
  it("grade exactly as they did before the engine", () => {
    const itemArb = fc.record({
      score: fc.option(fc.double({ min: 0, max: 100, noNaN: true }), { nil: null }),
      weight: fc.double({ min: 0, max: 100, noNaN: true }),
    });
    fc.assert(
      fc.property(fc.array(itemArb, { maxLength: 12 }), (rows) => {
        const items = rows.map((r) => makeItem(r));
        const expected = legacyAverage(items);
        const actual = currentGradePercent(makeCourse({ items }));
        if (expected === null) expect(actual).toBeNull();
        else expect(actual).toBeCloseTo(expected, 8);
      }),
    );
  });
});

describe("courses with categories", () => {
  const tests = { id: crypto.randomUUID(), name: "Term tests", weight: 30, rankWeights: [20, 10] };
  const final = makeItem({ kind: "test", name: "Final", score: 82, weight: 70 });
  const course = makeCourse({
    grading: {
      categories: [tests],
      schemes: [],
      finalCategoryId: final.id,
      finalExamRule: { minPercent: 40, capPercent: 47 },
      bonusPoints: 0,
    },
    items: [
      makeItem({ kind: "test", name: "T1", score: 60.5, categoryId: tests.id }),
      makeItem({ kind: "test", name: "T2", score: 73, categoryId: tests.id }),
      final,
    ],
  });

  it("mixes categories with items weighted on their own", () => {
    const g = toGradingCourse(course);
    expect(g.categories.map((c) => c.id)).toEqual([tests.id, final.id]);
    // 73% × 20 + 60.5% × 10 + 82% × 70
    expect(currentGradePercent(course)).toBeCloseTo(14.6 + 6.05 + 57.4, 10);
  });

  it("applies a final-exam rule set on an uncategorized item", () => {
    // 39% on the final: 47.95% before the rule, capped at 47%.
    const failed = { ...course, items: course.items.map((i) => (i.id === final.id ? { ...i, score: 39 } : i)) };
    expect(currentGradePercent(failed)).toBe(47);
  });

  it("leaves pass/fail courses out of the GPA", () => {
    const graded = makeCourse({ items: [makeItem({ score: 95, weight: 100 })] });
    const passFail = makeCourse({ passFail: true, items: [makeItem({ score: 55, weight: 100 })] });
    expect(gpaFromCourses([graded, passFail])).toBe(4);
  });
});

describe("pruneGrading", () => {
  it("drops references to deleted items so the course still validates", () => {
    const final = makeItem({ name: "Final", weight: 50 });
    const a1 = makeItem({ name: "A1", weight: 50 });
    const grading = {
      categories: [],
      schemes: [{ id: crypto.randomUUID(), name: "Alt", weights: { [final.id]: 60, [a1.id]: 40 } }],
      finalCategoryId: final.id,
      finalExamRule: { minPercent: 40, capPercent: null },
      bonusPoints: 0,
    };
    const items = [a1];

    expect(CourseSchema.safeParse(makeCourse({ grading, items })).success).toBe(false);
    const pruned = pruneGrading(grading, items);
    expect(pruned.finalCategoryId).toBeNull();
    expect(pruned.schemes[0].weights).toEqual({ [a1.id]: 40 });
    expect(CourseSchema.safeParse(makeCourse({ grading: pruned, items })).success).toBe(true);
  });
});
