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
import { gradeCourseModel } from "@/lib/grading/course";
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
