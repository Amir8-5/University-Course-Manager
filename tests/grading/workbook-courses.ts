/**
 * The five courses from Grade_Tracker_Fall_2026.xlsx, entered exactly as in the
 * workbook. The workbook's computed cells are the expected values in the tests.
 */
import type { Assessment, Category, GradingCourse } from "@/lib/grading/types";

let seq = 0;

function cat(id: string, weight: number, extra: Partial<Category> = {}): Category {
  return { id, name: id, weight, ...extra };
}

function item(categoryId: string, earned: number | null, possible = 100, name?: string): Assessment {
  seq += 1;
  return { id: `${categoryId}-${seq}`, categoryId, name: name ?? `${categoryId} ${seq}`, earned, possible };
}

function items(categoryId: string, count: number, earned: number | null, possible = 1): Assessment[] {
  return Array.from({ length: count }, () => item(categoryId, earned, possible));
}

/** Three schemes; the best one counts. A final below 35% fails the course. */
export const CSC369: GradingCourse = {
  categories: [
    cat("tutorials", 10),
    cat("assignments", 24),
    cat("midterms", 30),
    cat("final", 35),
    cat("surveys", 1),
  ],
  schemes: [
    { id: "s1", name: "Midterms 15% each, final 35%", weights: { midterms: 30, final: 35 } },
    { id: "s2", name: "Midterms 13.5% each, final 38%", weights: { midterms: 27, final: 38 } },
    { id: "s3", name: "Midterms 12% each, final 41%", weights: { midterms: 24, final: 41 } },
  ],
  assessments: [
    ...items("tutorials", 10, 1),
    ...items("assignments", 2, 1),
    item("midterms", 39.5, 60),
    item("midterms", 63.3, 100),
    item("final", 72, 100),
    ...items("surveys", 4, 1),
  ],
  finalCategoryId: "final",
  finalExamRule: { minPercent: 35, capPercent: null },
};

/** Drop 3 lowest of 11 in two categories; better term test 20%, other 10%; final < 40% caps at 47%. */
export const CSC311: GradingCourse = {
  categories: [
    cat("prep", 6, { dropLowest: 3 }),
    cat("exercises", 6, { dropLowest: 3 }),
    cat("tests", 30, { rankWeights: [20, 10] }),
    cat("final", 41.5),
    cat("project", 15),
    cat("ethics", 1),
    cat("survey", 0.5),
  ],
  assessments: [
    ...items("prep", 11, 1),
    ...items("exercises", 11, 1),
    item("tests", 73),
    item("tests", 60.5),
    item("final", 82),
    item("project", 80),
    item("ethics", 1, 1),
    item("survey", 1, 1),
  ],
  finalCategoryId: "final",
  finalExamRule: { minPercent: 40, capPercent: 47 },
  bonusPoints: 0,
};

/** No drops, no final exam; Deliverable 5 (final demo) is still to come. */
export const CSC301: GradingCourse = {
  categories: [
    cat("quiz1", 3),
    cat("quizzes23", 4),
    cat("deliverables13", 48),
    cat("deliverable4", 15),
    cat("deliverable5", 20),
    cat("checkin", 1),
    cat("participation", 8),
    cat("reflection", 1),
  ],
  assessments: [
    item("quiz1", 2.86, 3),
    item("quizzes23", 1.53, 2),
    item("quizzes23", 1.95, 2),
    item("deliverables13", 91.5, 100),
    item("deliverables13", 14.6, 16),
    item("deliverables13", 12.84, 16),
    item("deliverable4", 80, 100),
    item("deliverable5", null),
    item("checkin", 99, 100),
    item("participation", null),
    item("reflection", null),
  ],
  finalCategoryId: "deliverable5",
};

/** Final not written yet; final < 40% caps at 47%. */
export const CSC384: GradingCourse = {
  categories: [cat("assignments", 40), cat("tests", 20), cat("final", 39), cat("surveys", 1)],
  assessments: [
    item("assignments", 99),
    item("assignments", 100),
    item("assignments", 100),
    item("assignments", 100),
    item("tests", 86),
    item("tests", 71),
    item("final", null),
    ...items("surveys", 5, 1),
  ],
  finalCategoryId: "final",
  finalExamRule: { minPercent: 40, capPercent: 47 },
};

/** Pass/fail in the workbook; a final below 40% fails the course. */
export const PHL245: GradingCourse = {
  categories: [cat("tests", 55), cat("quizzes", 10), cat("final", 35)],
  assessments: [
    item("tests", 76),
    item("tests", 77),
    item("tests", 71),
    item("tests", 56),
    ...items("quizzes", 12, 1),
    item("final", 40),
  ],
  finalCategoryId: "final",
  finalExamRule: { minPercent: 40, capPercent: null },
};

/** Returns a copy with the given category's assessments replaced. */
export function withScores(
  course: GradingCourse,
  categoryId: string,
  scores: Array<number | null>,
): GradingCourse {
  return {
    ...course,
    assessments: [
      ...course.assessments.filter((a) => a.categoryId !== categoryId),
      ...scores.map((s) => item(categoryId, s)),
    ],
  };
}
