import { describe, expect, it } from "vitest";
import { gradeCategory, gradeCourse } from "@/lib/grading/engine";
import type { Category, GradingCourse } from "@/lib/grading/types";
import { CSC301, CSC311, CSC369, CSC384, PHL245, withScores } from "./workbook-courses";

/** Workbook values are fractions rounded to ~1e-6; compare in percent to 4 decimals. */
const PRECISION = 4;

describe("matches Grade_Tracker_Fall_2026.xlsx", () => {
  it("CSC369: grades all three schemes and uses the best one", () => {
    const r = gradeCourse(CSC369);

    expect(r.schemes.map((s) => s.grade)).toEqual([
      expect.closeTo(79.569995, PRECISION),
      expect.closeTo(79.7929955, PRECISION),
      expect.closeTo(80.015996, PRECISION),
    ]);
    expect(r.scheme.schemeId).toBe("s3");
    expect(r.grade).toBeCloseTo(80.015996, PRECISION);
    expect(r.weightGraded).toBeCloseTo(100, PRECISION);
    expect(r.finalExam.status).toBe("met");
    expect(r.failsCourse).toBe(false);
  });

  it("CSC311: drops the 3 lowest of 11 and weights the better test 20%", () => {
    const r = gradeCourse(CSC311);

    expect(r.grade).toBeCloseTo(80.18, PRECISION);
    expect(r.weightGraded).toBeCloseTo(100, PRECISION);

    const prep = r.scheme.categories.find((c) => c.categoryId === "prep")!;
    expect(prep).toMatchObject({ itemCount: 11, keptCount: 8, enteredCount: 11 });
    // All scores tie at 100%, so the last three in list order are dropped (weeks 9, 11, 12).
    const prepIds = CSC311.assessments.filter((a) => a.categoryId === "prep").map((a) => a.id);
    expect(prep.droppedIds).toEqual(prepIds.slice(8));

    const tests = r.scheme.categories.find((c) => c.categoryId === "tests")!;
    expect(tests.pointsEarned).toBeCloseTo(20.65, PRECISION); // 73% × 20 + 60.5% × 10
    expect(tests.average).toBeCloseTo(68.8333333, PRECISION);
    expect(r.finalExam.status).toBe("met");
  });

  it("CSC301: grades only the work entered so far", () => {
    const r = gradeCourse(CSC301);

    expect(r.grade).toBeCloseTo(86.49295634, PRECISION);
    expect(r.weightGraded).toBeCloseTo(71, PRECISION);
    expect(r.weightRemaining).toBeCloseTo(29, PRECISION);
    expect(r.pointsEarned).toBeCloseTo(61.409999, PRECISION);
    expect(r.finalExam).toEqual({ status: "no_rule", average: null, weightRemaining: 20 });

    // Items in a category weigh the same, whatever their point totals.
    const d13 = r.scheme.categories.find((c) => c.categoryId === "deliverables13")!;
    expect(d13.average).toBeCloseTo(87.6666667, PRECISION);
  });

  it("CSC384: final not written yet", () => {
    const r = gradeCourse(CSC384);

    expect(r.grade).toBeCloseTo(92.78688525, PRECISION);
    expect(r.pointsEarned).toBeCloseTo(56.6, PRECISION);
    expect(r.weightRemaining).toBeCloseTo(39, PRECISION);
    expect(r.finalExam).toMatchObject({ status: "not_entered", weightRemaining: 39 });
  });

  it("PHL245: a final exactly at the minimum passes", () => {
    const r = gradeCourse(PHL245);

    expect(r.grade).toBeCloseTo(62.5, PRECISION);
    expect(r.finalExam.status).toBe("met");
    expect(r.failsCourse).toBe(false);
  });
});

describe("alternative schemes", () => {
  it("CSC369 before the final: the first scheme gives the current grade", () => {
    const r = gradeCourse(withScores(CSC369, "final", [null]));

    // Scheme 3 leaves 41% for the final, so on graded work alone it looks best (85.59%),
    // but the best scheme only counts for the finished course.
    expect(r.schemes.map((s) => s.grade)).toEqual([
      expect.closeTo(83.6461538, PRECISION), // (35 + 30 × 64.5667%) / 65
      expect.closeTo(84.5693548, PRECISION), // (35 + 27 × 64.5667%) / 62
      expect.closeTo(85.5864407, PRECISION),
    ]);
    expect(r.fullyGraded).toBe(false);
    expect(r.scheme.schemeId).toBe("s1");
    expect(r.grade).toBeCloseTo(83.6461538, PRECISION);
    expect(r.weightRemaining).toBeCloseTo(35, PRECISION);
    expect(r.finalExam).toEqual({ status: "not_entered", average: null, weightRemaining: 35 });
  });

  it("an expected item that isn't listed yet keeps the course from counting as fully graded", () => {
    const course = { ...CSC369, categories: CSC369.categories.map((c) => (c.id === "assignments" ? { ...c, expectedCount: 3 } : c)) };
    const r = gradeCourse(course);
    expect(r.fullyGraded).toBe(false);
    expect(r.scheme.schemeId).toBe("s1");
  });
});

describe("final exam rules", () => {
  it("caps the course grade when the final is below the minimum", () => {
    const r = gradeCourse(withScores(CSC311, "final", [35]));

    expect(r.gradeBeforeRules!).toBeGreaterThan(47);
    expect(r.grade).toBe(47);
    expect(r.finalExam.status).toBe("below_minimum");
    expect(r.failsCourse).toBe(false);
  });

  it("fails the course when the rule has no cap", () => {
    const r = gradeCourse(withScores(PHL245, "final", [39.9]));

    expect(r.finalExam.status).toBe("below_minimum");
    expect(r.failsCourse).toBe(true);
    expect(r.grade).toBe(r.gradeBeforeRules);
  });
});

describe("categories", () => {
  const all = (scores: Array<number | null>) =>
    scores.map((earned, i) => ({ id: `q${i}`, categoryId: "q", name: `Quiz ${i}`, earned }));

  it("doesn't drop anything until more items are graded than will be kept", () => {
    const quizzes: Category = { id: "q", name: "Quizzes", weight: 6, dropLowest: 3, expectedCount: 11 };
    const r = gradeCategory(quizzes, all([50, 60, 70, 80, 90]), 6);

    expect(r.droppedIds).toEqual([]);
    expect(r.average).toBe(70);
    expect(r.weightGraded).toBeCloseTo((6 * 5) / 8, 10);
  });

  it("counts rows that aren't listed yet toward the expected total", () => {
    const quizzes: Category = { id: "q", name: "Quizzes", weight: 12, expectedCount: 12 };
    const r = gradeCategory(quizzes, all([100, 100, 100]), 12);

    expect(r.itemCount).toBe(12);
    expect(r.weightGraded).toBe(3);
  });

  it("gives the higher rank weight to the only test written so far", () => {
    const tests: Category = { id: "q", name: "Tests", weight: 30, rankWeights: [20, 10] };
    const r = gradeCategory(tests, all([60, null]), 30);

    expect(r.weightGraded).toBe(20);
    expect(r.pointsEarned).toBe(12);
  });

  it("scales rank weights to a scheme's category weight", () => {
    const tests: Category = { id: "q", name: "Tests", weight: 30, rankWeights: [20, 10] };
    const r = gradeCategory(tests, all([90, 60]), 15);

    expect(r.weightGraded).toBe(15);
    expect(r.pointsEarned).toBeCloseTo(90 * 0.1 + 60 * 0.05, 10);
  });

  it("supports totalling points instead of averaging percentages", () => {
    const labs: Category = { id: "q", name: "Labs", weight: 10, aggregation: "points" };
    const r = gradeCategory(
      labs,
      [
        { id: "a", categoryId: "q", name: "Lab 1", earned: 5, possible: 10 },
        { id: "b", categoryId: "q", name: "Lab 2", earned: 90, possible: 90 },
      ],
      10,
    );

    expect(r.average).toBe(95); // 95 / 100 points, not the 75% average of percentages
  });
});

describe("course totals", () => {
  it("has no grade until something is graded", () => {
    const blank: GradingCourse = {
      categories: [{ id: "a", name: "A", weight: 100 }],
      assessments: [{ id: "1", categoryId: "a", name: "A1", earned: null }],
    };
    expect(gradeCourse(blank).grade).toBeNull();
  });

  it("adds bonus points on top of graded work", () => {
    const r = gradeCourse({ ...CSC311, bonusPoints: 1 });
    expect(r.grade).toBeCloseTo(81.18, PRECISION);
  });

  it("keeps the first scheme when schemes tie", () => {
    const r = gradeCourse({
      categories: [{ id: "a", name: "A", weight: 100 }],
      assessments: [{ id: "1", categoryId: "a", name: "A1", earned: 80 }],
      schemes: [
        { id: "x", name: "X", weights: {} },
        { id: "y", name: "Y", weights: {} },
      ],
    });
    expect(r.scheme.schemeId).toBe("x");
  });
});
