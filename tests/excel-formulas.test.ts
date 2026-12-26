/** Recalculates an exported workbook's live formulas, the way Excel does after an edit. */
import { describe, expect, it } from "vitest";
import type { Worksheet } from "exceljs";
import { HyperFormula } from "hyperformula";
import { buildGradeTrackerWorkbook } from "@/lib/excel/export";
import { parseGradeTrackerWorkbook } from "@/lib/excel/import";
import { gradeCourseModel } from "@/lib/grading/course";
import type { Category } from "@/lib/grading/types";
import type { Course, GradeItem } from "@/lib/types";
import { CSC301, CSC311, CSC369 } from "./grading/workbook-courses";
import { makeCourse, makeItem } from "./fixtures";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function sheetCells(ws: Worksheet) {
  const rows: (string | number | null)[][] = [];
  for (let r = 1; r <= ws.rowCount; r++) {
    const row: (string | number | null)[] = [];
    for (let c = 1; c <= ws.columnCount; c++) {
      const v = ws.getCell(r, c).value;
      if (v && typeof v === "object" && "formula" in v) row.push(`=${v.formula}`);
      else if (v instanceof Date) row.push(null);
      else row.push((v as string | number | null) ?? null);
    }
    rows.push(row);
  }
  return rows;
}

/** The course's current grade as the sheet's own formulas work it out, 0–100. */
async function recalculated(course: Course): Promise<number> {
  const wb = await buildGradeTrackerWorkbook({ courses: [course] });
  const sheets = Object.fromEntries(wb.worksheets.map((ws) => [ws.name, sheetCells(ws)]));
  const hf = HyperFormula.buildFromSheets(sheets, {
    licenseKey: "gpl-v3",
    // Excel always treats SUMPRODUCT arguments as arrays; this evaluator has to be told to.
    useArrayArithmetic: true,
  });
  const sheet = hf.getSheetId(wb.worksheets.find((ws) => !["Overall", "What I Need", "_cm"].includes(ws.name))!.name)!;
  const value = hf.getCellValue({ sheet, row: 4, col: 1 });
  expect(typeof value, `B5 is ${JSON.stringify(value)}`).toBe("number");
  return (value as number) * 100;
}

function quizzes(category: Partial<Category>, scores: [number, number | null][]): Course {
  const id = uuid(1);
  const items = scores.map(([score, possible], i) =>
    makeItem({ id: uuid(10 + i), name: `Quiz ${i + 1}`, categoryId: id, score, possible, workStatus: "graded" }),
  );
  const base = makeCourse({ code: "CSC100", title: "Test", status: "in_progress", items });
  return {
    ...base,
    grading: { ...base.grading, categories: [{ id, name: "Quizzes", weight: 100, ...category }] },
  };
}

function golden(code: string, gc: typeof CSC301): Course {
  const items: GradeItem[] = gc.assessments.map((a, i) =>
    makeItem({ id: uuid(500 + i), name: a.name, score: a.earned, possible: a.possible ?? 100, categoryId: a.categoryId }),
  );
  return makeCourse({
    code,
    title: code,
    status: "in_progress",
    items,
    grading: {
      categories: gc.categories,
      schemes: gc.schemes ?? [],
      finalCategoryId: gc.finalCategoryId ?? null,
      finalExamRule: gc.finalExamRule ?? null,
      bonusPoints: gc.bonusPoints ?? 0,
    },
  });
}

describe("exported formulas agree with the grading engine", () => {
  it("drops the right number of items when scores are tied", async () => {
    const course = quizzes({ dropLowest: 1 }, [[90, 100], [80, 100], [80, 100]]);
    expect(gradeCourseModel(course).grade).toBeCloseTo(85, 6);
    expect(await recalculated(course)).toBeCloseTo(85, 6);
  });

  it("leaves dropped items out of a points total", async () => {
    const course = quizzes({ dropLowest: 1, aggregation: "points" }, [[9, 10], [40, 50], [1, 20]]);
    expect(await recalculated(course)).toBeCloseTo(gradeCourseModel(course).grade!, 6);
  });

  it("pairs the best score with the biggest weight", async () => {
    const course = quizzes({ rankWeights: [50, 30, 20] }, [[60, 100], [90, 100], [90, 100]]);
    expect(await recalculated(course)).toBeCloseTo(gradeCourseModel(course).grade!, 4);
  });

  it("matches on the real courses, with and without alternative weightings", async () => {
    for (const [code, gc] of [["CSC301", CSC301], ["CSC311", CSC311], ["CSC369", CSC369]] as const) {
      const course = golden(code, gc);
      expect(await recalculated(course), code).toBeCloseTo(gradeCourseModel(course).grade!, 4);
    }
  });

  it("keeps two categories with the same name apart", async () => {
    const course = makeCourse({
      code: "CSC100",
      status: "in_progress",
      items: [
        makeItem({ id: uuid(11), categoryId: uuid(1), score: 100, possible: 100 }),
        makeItem({ id: uuid(12), categoryId: uuid(2), score: 50, possible: 100 }),
      ],
    });
    course.grading.categories = [
      { id: uuid(1), name: "Tests", weight: 20 },
      { id: uuid(2), name: "Tests", weight: 80 },
    ];
    expect(await recalculated(course)).toBeCloseTo(60, 6);
  });
});

describe("Excel round trip", () => {
  async function roundTrip(course: Course) {
    const wb = await buildGradeTrackerWorkbook({ courses: [course] });
    const { courses } = await parseGradeTrackerWorkbook((await wb.xlsx.writeBuffer()) as unknown as ArrayBuffer);
    return courses[0];
  }

  it("brings back everything a course holds, including what the sheet has no column for", async () => {
    const cat = uuid(1);
    const alone = uuid(20);
    const course = makeCourse({
      code: "CSC-384",
      title: "Co-op: AI - Part 1",
      status: "in_progress",
      creditHours: 0.5,
      items: [
        makeItem({ id: uuid(10), name: "T1", kind: "other", categoryId: cat, score: 80, possible: null, workStatus: "graded" }),
        makeItem({ id: uuid(11), name: "T2", kind: "other", categoryId: cat, workStatus: "submitted", dueDate: "2026-10-15" }),
        makeItem({ id: alone, name: "Final", kind: "test", weight: 40, workStatus: "in_progress" }),
      ],
      grading: {
        categories: [{ id: cat, name: "Tests", weight: 60, rankWeights: [40, 20] }],
        schemes: Array.from({ length: 10 }, (_, i) => ({ id: uuid(100 + i), name: `Alt ${i}`, weights: { [cat]: 50, [alone]: 50 } })),
        finalCategoryId: alone,
        finalExamRule: { minPercent: 40, capPercent: 47 },
        bonusPoints: 2,
      },
    });
    const back = await roundTrip(course);

    expect(back).toMatchObject({ code: "CSC-384", title: "Co-op: AI - Part 1", metaCourseId: course.id });
    expect(back.grading.categories).toEqual([{ id: cat, name: "Tests", weight: 60, rankWeights: [40, 20], expectedCount: 2 }]);
    expect(back.grading.schemes.map((s) => s.name)).toEqual(course.grading.schemes.map((s) => s.name));
    expect(back.grading).toMatchObject({ finalCategoryId: alone, finalExamRule: { minPercent: 40, capPercent: 47 }, bonusPoints: 2 });
    for (const item of course.items) {
      const { id, kind, name, weight, categoryId, score, possible, dueDate, workStatus } = item;
      const got = back.items.find((i) => i.id === id);
      expect(got, name).toMatchObject({ kind, name, weight, categoryId, score, dueDate, workStatus });
      if (score !== null) expect(got!.possible).toBe(possible);
    }
  });

  it("doesn't invent a code for a course without one", async () => {
    expect(await roundTrip(makeCourse({ code: "", title: "Linear Algebra", status: "in_progress" }))).toMatchObject({
      code: "",
      title: "Linear Algebra",
    });
  });
});
