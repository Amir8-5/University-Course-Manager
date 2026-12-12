/** Server-renders the grading components to check what they show, without a browser. */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/actions/db", () => ({
  saveCourseAction: vi.fn(async () => {}),
  deleteCourseAction: vi.fn(async () => {}),
}));

import { CategorySection } from "@/components/CategorySection";
import { GradeItemRow } from "@/components/GradeItemRow";
import { GradingSettings } from "@/components/GradingSettings";
import { SyllabusImportPreview } from "@/components/SyllabusImportPreview";
import { toCourseImport } from "@/lib/syllabus/to-course";
import { WhatDoINeed } from "@/components/WhatDoINeed";
import { gradeCourseModel, schemeAheadModel } from "@/lib/grading/course";
import { makeCourse, makeItem } from "./fixtures";

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("CategorySection", () => {
  it("shows points, the dropped score and the category summary", () => {
    const quizzes = { id: crypto.randomUUID(), name: "Quizzes", weight: 10, dropLowest: 1 };
    const items = [
      makeItem({ name: "Quiz 1", score: 14.5, possible: 16, categoryId: quizzes.id, dueDate: "2026-09-18" }),
      makeItem({ name: "Quiz 2", score: 40, categoryId: quizzes.id }),
      makeItem({ name: "Quiz 3", score: 95, categoryId: quizzes.id }),
    ];
    const course = makeCourse({ grading: { ...makeCourse().grading, categories: [quizzes] }, items });
    const result = gradeCourseModel(course).scheme.categories.find((c) => c.categoryId === quizzes.id);

    const html = text(
      renderToStaticMarkup(createElement(CategorySection, { courseId: course.id, category: quizzes, items, result })),
    );

    expect(html).toContain("14.5 / 16 (90.6%)");
    expect(html).toContain("40.00% Dropped");
    expect(html).toContain("Average 92.81% · 2 of 2 counted · 1 dropped");
    expect(html).not.toContain("Weight (%) Type"); // categorized rows have no per-item weight
  });
});

describe("GradeItemRow", () => {
  it("shows type and weight only for items weighted on their own", () => {
    const item = makeItem({ kind: "test", name: "Final exam", score: 72, weight: 40, dueDate: "2026-12-15" });
    const render = (standalone: boolean) =>
      text(
        renderToStaticMarkup(
          createElement("table", null, createElement("tbody", null, createElement(GradeItemRow, { courseId: "c", item, standalone }))),
        ),
      );

    expect(render(true)).toMatch(/Test Final exam 72\.00% 40\.00% Dec 15/);
    expect(render(false)).toMatch(/Final exam 72\.00% Dec 15/);
    expect(render(false)).not.toContain("40.00%");
  });
});

describe("What do I need? and grading rules", () => {
  /** CSC384 from the Fall 2026 workbook, entered the way the app stores it. */
  function csc384() {
    const assignments = { id: crypto.randomUUID(), name: "Assignments", weight: 40 };
    const tests = { id: crypto.randomUUID(), name: "Term tests", weight: 20 };
    const surveys = { id: crypto.randomUUID(), name: "Surveys", weight: 1 };
    const final = makeItem({ kind: "test", name: "Final exam", weight: 39 });
    return makeCourse({
      grading: {
        categories: [assignments, tests, surveys],
        schemes: [],
        finalCategoryId: final.id,
        finalExamRule: { minPercent: 40, capPercent: 47 },
        bonusPoints: 0,
      },
      items: [
        ...[99, 100, 100, 100].map((score) => makeItem({ score, categoryId: assignments.id })),
        ...[86, 71].map((score) => makeItem({ score, categoryId: tests.id })),
        ...Array.from({ length: 5 }, () => makeItem({ score: 1, possible: 1, categoryId: surveys.id })),
        final,
      ],
    });
  }

  it("lists what each letter needs, including the jump at the final's minimum", () => {
    const course = csc384();
    const html = text(renderToStaticMarkup(createElement(WhatDoINeed, { course })));

    expect(html).toContain("Highest grade still possible: 95.60%");
    expect(html).toMatch(/A\+ 90% 85\.64% 85\.64%/);
    expect(html).toMatch(/B- 70% 40\.00% 40\.00%/); // not 34.36%: below 40% the grade is capped at 47%
    expect(html).toMatch(/D- 50% 40\.00%/);
  });

  it("doesn't call every grade out of reach on the final before anything is graded", () => {
    const fresh = csc384();
    const course = { ...fresh, items: fresh.items.map((i) => ({ ...i, score: null })) };
    const html = text(renderToStaticMarkup(createElement(WhatDoINeed, { course })));

    expect(html).not.toContain("Out of reach");
    // No current grade to keep on the rest, so no final column yet.
    expect(html).not.toContain("On the final");
    expect(html).toMatch(/A\+ 90% 90\.00%/);
    expect(html).toMatch(/D- 50% 50\.00%/);
  });

  it("keeps the listed weights until the final is graded, and says which weighting is ahead", () => {
    const course = csc384();
    const final = course.items.at(-1)!;
    const withScheme = {
      ...course,
      grading: {
        ...course.grading,
        schemes: [{ id: crypto.randomUUID(), name: "Heavier final", weights: { [final.id]: 59, [course.grading.categories[1].id]: 0 } }],
      },
    };
    const result = gradeCourseModel(withScheme);

    // Not 100%: under Heavier final only the assignments and surveys are graded so far.
    expect(result.scheme.name).toBe("Weights as listed");
    expect(result.grade).toBeCloseTo(92.78688525, 8);
    // 92.79% on the final under Heavier final: 39.9 + 1 + 59 × 92.79%.
    expect(schemeAheadModel(withScheme)).toEqual({
      name: "Heavier final",
      grade: expect.closeTo(95.6442623, 6),
      inUseGrade: expect.closeTo(92.78688525, 6),
    });
    const html = text(renderToStaticMarkup(createElement(GradingSettings, { course: withScheme, result })));
    expect(html).toContain("In use now: Weights as listed");
  });

  it("uses the best of the listed weights and each alternative weighting", () => {
    const course = csc384();
    const final = course.items.at(-1)!;
    const graded = {
      ...course,
      items: course.items.map((i) => (i.id === final.id ? { ...i, score: 95 } : i)),
      grading: {
        ...course.grading,
        schemes: [{ id: crypto.randomUUID(), name: "Heavier final", weights: { [final.id]: 59, [course.grading.categories[1].id]: 0 } }],
      },
    };
    // Term tests (78.5%) moved onto a 95% final: 96.95% vs 93.65% with the listed weights.
    const result = gradeCourseModel(graded);

    expect(result.scheme.name).toBe("Heavier final");
    expect(result.grade).toBeCloseTo(96.95, 8);
    const html = text(renderToStaticMarkup(createElement(GradingSettings, { course: graded, result })));
    expect(html).toContain("In use now: Heavier final");
  });
});

describe("SyllabusImportPreview", () => {
  it("shows categories, the final-exam rule, weightings, warnings and notes", () => {
    const group = { kind: "assignment" as const, dropLowest: 0, weightsByRank: null, items: [] };
    const preview = toCourseImport({
      components: [
        { ...group, name: "Weekly preparation", weight: 6, count: 11, dropLowest: 3 },
        { ...group, name: "Term tests", kind: "test", weight: 30, count: 2, weightsByRank: [20, 10] },
        { ...group, name: "Labs", weight: 10, count: null, dropLowest: 1 },
        { ...group, name: "Final exam", kind: "test", weight: 41.5, count: 1, items: [{ name: "Final exam", dueDate: "2026-12-15" }] },
      ],
      finalExam: { component: "Final exam", minimumPercent: 40, belowMinimum: "cap", capPercent: 47 },
      alternativeWeightings: [{ name: "Heavier final", weights: [{ component: "Final exam", weight: 51.5 }, { component: "Term tests", weight: 20 }] }],
      notes: ["A missed test's weight moves to the final."],
    });

    const html = text(renderToStaticMarkup(createElement(SyllabusImportPreview, { preview, truncated: true })));

    expect(html).toContain("only the parts about grading were read");
    expect(html).toContain("Weekly preparation Assignment 6% best 8 of 11 count");
    expect(html).toContain("Term tests Test 30% 2 items · by rank: 20%, 10%");
    expect(html).toContain("Labs — 10% number of items not given · lowest 1 dropped");
    expect(html).toContain("how many there are, so add them as they come"); // warning for Labs
    expect(html).toContain("Final exam Test 41.5% due 2026-12-15");
    expect(html).toContain("Total 87.5%");
    expect(html).toContain("Weights add up to 87.5%, not 100%."); // a warning to check
    expect(html).toContain("Final-exam rule: below 40% on Final exam, the course grade is capped at 47%.");
    expect(html).toContain("Heavier final: Final exam 51.5%, Term tests 20%");
    expect(html).toContain("weight moves to the final.");
  });
});
