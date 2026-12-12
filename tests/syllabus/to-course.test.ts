import { describe, expect, it } from "vitest";
import { gradeCourse } from "@/lib/grading/engine";
import { gradeCourseModel } from "@/lib/grading/course";
import type { ExtractedComponent, Extraction } from "@/lib/syllabus/schema";
import { singular, toCourseImport, type CourseImport } from "@/lib/syllabus/to-course";
import { CourseSchema } from "@/lib/validation";
import { makeCourse } from "../fixtures";
import { PHL245 } from "../grading/workbook-courses";

function component(fields: Partial<ExtractedComponent> & Pick<ExtractedComponent, "name" | "weight">): ExtractedComponent {
  return { kind: "assignment", count: 1, dropLowest: 0, weightsByRank: null, items: [], ...fields };
}

function extraction(fields: Partial<Extraction>): Extraction {
  return { components: [], finalExam: null, alternativeWeightings: [], notes: [], ...fields };
}

function asCourse(imported: CourseImport) {
  const { categories, items, schemes, finalCategoryId, finalExamRule } = imported;
  return makeCourse({ grading: { categories, schemes, finalCategoryId, finalExamRule, bonusPoints: 0 }, items });
}

/** PHL245 as its syllabus states it. */
const phl245 = extraction({
  components: [
    component({ name: "In-Class Tests", kind: "test", weight: 55, count: 4 }),
    component({ name: "Weekly Online Quizzes", kind: "test", weight: 10, count: 12 }),
    component({ name: "Final Exam", kind: "test", weight: 35 }),
  ],
  finalExam: { component: "Final Exam", minimumPercent: 40, belowMinimum: "fail", capPercent: null },
});

describe("toCourseImport", () => {
  it("PHL245: groups become categories with their items, and grade like the workbook", () => {
    const imported = toCourseImport(phl245);

    expect(imported.categories.map((c) => [c.name, c.weight, c.expectedCount])).toEqual([
      ["In-Class Tests", 55, 4],
      ["Weekly Online Quizzes", 10, 12],
    ]);
    expect(imported.items.map((i) => i.name).slice(0, 5)).toEqual([
      "In-Class Test 1",
      "In-Class Test 2",
      "In-Class Test 3",
      "In-Class Test 4",
      "Weekly Online Quiz 1",
    ]);
    const final = imported.items.at(-1)!;
    expect(final).toMatchObject({ name: "Final Exam", weight: 35, categoryId: null });
    expect(imported.finalCategoryId).toBe(final.id);
    expect(imported.finalExamRule).toEqual({ minPercent: 40, capPercent: null });
    expect(imported.warnings).toEqual([]);

    // The workbook's scores give the workbook's grade.
    const scores = [76, 77, 71, 56, ...Array(12).fill(100), 40];
    const course = asCourse(imported);
    course.items = course.items.map((i, n) => ({ ...i, score: scores[n] }));
    expect(gradeCourseModel(course).grade).toBeCloseTo(gradeCourse(PHL245).grade!, 8);
    expect(() => CourseSchema.parse(course)).not.toThrow();
  });

  it("CSC311: keeps drops, weights by rank and a capping final rule", () => {
    const imported = toCourseImport(
      extraction({
        components: [
          component({ name: "Weekly Prep", weight: 6, count: 11, dropLowest: 3 }),
          component({ name: "Term Tests", kind: "test", weight: 30, count: 2, weightsByRank: [20, 10] }),
          component({ name: "Labs", weight: 10, count: 5, weightsByRank: [2, 2, 2, 2, 2] }),
          component({ name: "Final Exam", kind: "test", weight: 54 }),
        ],
        finalExam: { component: "Final", minimumPercent: 40, belowMinimum: "cap", capPercent: 47 },
      }),
    );

    const [prep, tests, labs] = imported.categories;
    expect(prep).toMatchObject({ weight: 6, dropLowest: 3, expectedCount: 11 });
    expect(tests).toMatchObject({ weight: 30, rankWeights: [20, 10], expectedCount: 2 });
    expect(labs.rankWeights).toBeUndefined(); // equal weights are the default
    expect(imported.items.filter((i) => i.categoryId === prep.id)).toHaveLength(11);
    // "Final" finds "Final Exam".
    expect(imported.finalCategoryId).toBe(imported.items.at(-1)!.id);
    expect(imported.finalExamRule).toEqual({ minPercent: 40, capPercent: 47 });
  });

  it("maps alternative weightings to ids and drops ones that match the listed weights", () => {
    const imported = toCourseImport(
      extraction({
        components: [
          component({ name: "Midterm", kind: "test", weight: 30 }),
          component({ name: "Final exam", kind: "test", weight: 70 }),
        ],
        alternativeWeightings: [
          { name: "Final only", weights: [{ component: "Midterm", weight: 0 }, { component: "Final exam", weight: 100 }] },
          { name: "Same as listed", weights: [{ component: "Midterm", weight: 30 }] },
          { name: "Typo", weights: [{ component: "Quizzes", weight: 10 }, { component: "Final exam", weight: 60 }] },
        ],
      }),
    );
    const [midterm, final] = imported.items;

    expect(imported.schemes.map((s) => s.name)).toEqual(["Final only", "Typo"]);
    expect(imported.schemes[0].weights).toEqual({ [midterm.id]: 0, [final.id]: 100 });
    expect(imported.schemes[1].weights).toEqual({ [final.id]: 60 });
    expect(imported.warnings).toEqual(['"Typo" mentions "Quizzes", which isn\'t a component, so it was left out.']);
  });

  it("clamps what doesn't fit and says what to check", () => {
    const imported = toCourseImport(
      extraction({
        components: [
          component({ name: "Project", weight: 120, items: [{ name: "Project", dueDate: "2026-02-30" }] }),
          component({ name: "Quizzes", kind: "test", weight: 10, count: 3, dropLowest: 3 }),
          component({ name: "Labs", weight: 5, count: null, dropLowest: 1 }),
        ],
        finalExam: { component: "Final exam", minimumPercent: 50, belowMinimum: null, capPercent: null },
        notes: ["  Up to 2% bonus for research participation.  ", ""],
      }),
    );

    expect(imported.items[0]).toMatchObject({ weight: 100, dueDate: null });
    expect(imported.categories[0].dropLowest).toBeUndefined();
    expect(imported.categories[1]).toMatchObject({ dropLowest: 1 });
    expect(imported.categories[1].expectedCount).toBeUndefined();
    expect(imported.finalCategoryId).toBeNull();
    expect(imported.warnings).toEqual([
      "Quizzes: can't drop 3 of 3, so nothing is dropped.",
      "Labs: the syllabus doesn't say how many there are, so add them as they come.",
      'The final exam ("Final exam") isn\'t one of the components, so no final-exam rule was set.',
      "Weights add up to 115%, not 100%.",
    ]);
    expect(imported.notes).toEqual(["Up to 2% bonus for research participation."]);
    expect(() => CourseSchema.parse(asCourse(imported))).not.toThrow();
  });

  it("assumes failing when the syllabus sets a minimum without saying what happens", () => {
    const imported = toCourseImport({
      ...phl245,
      finalExam: { component: "Final Exam", minimumPercent: 40, belowMinimum: null, capPercent: null },
    });
    expect(imported.finalExamRule).toEqual({ minPercent: 40, capPercent: null });
    expect(imported.warnings).toEqual(["Assumed a final below 40% fails the course."]);
  });

  it("uses named items and their due dates", () => {
    const imported = toCourseImport(
      extraction({
        components: [
          component({
            name: "Assignments",
            weight: 100,
            count: 3,
            items: [
              { name: "A1: Search", dueDate: "2026-10-03" },
              { name: "A2: CSPs", dueDate: "October 24" },
            ],
          }),
        ],
      }),
    );
    expect(imported.items.map((i) => [i.name, i.dueDate])).toEqual([
      ["A1: Search", "2026-10-03"],
      ["A2: CSPs", null],
      ["Assignment 3", null],
    ]);
  });

  it("warns when nothing was found", () => {
    expect(toCourseImport(extraction({})).warnings).toEqual([
      "No graded components were found. Try the pages with the grading scheme, or paste that part as text.",
    ]);
  });
});

describe("singular", () => {
  it.each([
    ["Quizzes", "Quiz"],
    ["Weekly labs", "Weekly lab"],
    ["Case studies", "Case study"],
    ["Sketches", "Sketch"],
    ["Tests (4)", "Test"],
    ["Homework", "Homework"],
    ["Class", "Class"],
  ])("%s → %s", (plural, one) => expect(singular(plural)).toBe(one));
});
