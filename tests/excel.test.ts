import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import type { Course } from "../lib/types";
import { DEFAULT_4_SCALE } from "../lib/gpa-scales";
import { gradeCourseModel } from "../lib/grading/course";
import { buildGradeTrackerWorkbook } from "../lib/excel/export";
import { parseGradeTrackerWorkbook } from "../lib/excel/import";
import { CSC301, CSC311, CSC369 } from "./grading/workbook-courses";

function toCourse(id: string, code: string, title: string, gc: typeof CSC301): Course {
  return {
    id,
    code,
    title,
    creditHours: 0.5,
    status: "in_progress",
    term: "Fall 2026",
    finalPercent: null,
    passFail: false,
    grading: {
      categories: gc.categories,
      schemes: gc.schemes ?? [],
      finalCategoryId: gc.finalCategoryId ?? null,
      finalExamRule: gc.finalExamRule ?? null,
      bonusPoints: gc.bonusPoints ?? 0,
    },
    items: gc.assessments.map((a) => ({
      id: /^[0-9a-f-]{36}$/i.test(a.id) ? a.id : crypto.randomUUID(),
      kind: "assignment",
      name: a.name,
      score: a.earned,
      weight: 0,
      categoryId: a.categoryId,
      possible: a.possible ?? 100,
      dueDate: a.dueDate ?? null,
      workStatus: a.earned !== null ? "graded" : "todo",
    })),
  };
}

describe("Excel export and import", () => {
  it("exports golden courses with cached formula values matching the grading engine", async () => {
    const courses: Course[] = [
      toCourse("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "CSC369", "Operating Systems", CSC369),
      toCourse("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "CSC311", "Machine Learning", CSC311),
      toCourse("cccccccc-cccc-4ccc-8ccc-cccccccccccc", "CSC301", "Software Engineering", CSC301),
      {
        id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        code: "MAT137",
        title: "Calculus",
        creditHours: 1.0,
        status: "completed",
        term: "Winter 2026",
        finalPercent: 88,
        passFail: false,
        grading: { categories: [], schemes: [], finalCategoryId: null, finalExamRule: null, bonusPoints: 0 },
        items: [],
      },
    ];

    const wb = await buildGradeTrackerWorkbook({ courses, grades: DEFAULT_4_SCALE });
    const names = wb.worksheets.map((w) => w.name);
    expect(names).toContain("Overall");
    expect(names).toContain("What I Need");
    expect(names).toContain("CSC369");
    expect(names).toContain("CSC311");
    expect(names).toContain("CSC301");
    expect(names).not.toContain("MAT137"); // completed gets Overall row only
    expect(wb.getWorksheet("_cm")?.state).toBe("veryHidden");

    for (const c of courses.slice(0, 3)) {
      const ws = wb.getWorksheet(c.code)!;
      const expected = gradeCourseModel(c);
      const b5 = ws.getCell("B5").value as { formula: string; result?: number };
      expect(b5.formula).toBeTruthy();
      expect(b5.result).toBeCloseTo((expected.grade ?? 0) / 100, 4);

      const b8 = ws.getCell("B8").value as { formula: string; result?: number };
      expect(b8.result).toBeCloseTo(expected.weightGraded / 100, 4);
    }

    // Round-trip through xlsx buffer
    const buf = await wb.xlsx.writeBuffer();
    const parsed = await parseGradeTrackerWorkbook(buf as ArrayBuffer);
    expect(parsed.error).toBeNull();
    expect(parsed.hasMeta).toBe(true);
    expect(parsed.courses).toHaveLength(3);

    const c369 = parsed.courses.find((c) => c.code === "CSC369")!;
    expect(c369.metaCourseId).toBe("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    expect(c369.title).toBe("Operating Systems");
    expect(c369.grading.schemes.length).toBe(3);
    expect(c369.grading.finalExamRule?.minPercent).toBeCloseTo(35, 1);

    const c311 = parsed.courses.find((c) => c.code === "CSC311")!;
    expect(c311.grading.categories.find((cat) => cat.name === "prep")?.dropLowest).toBe(3);
    expect(c311.grading.finalExamRule).toEqual({ minPercent: 40, capPercent: 47 });
  });

  it("imports a workbook without _cm metadata and rejects unrelated spreadsheets", async () => {
    const course = toCourse(
      "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
      "CSC384",
      "Artificial Intelligence",
      CSC301,
    );
    const wb = await buildGradeTrackerWorkbook({ courses: [course] });
    wb.removeWorksheet("_cm");
    const buf = await wb.xlsx.writeBuffer();

    const parsed = await parseGradeTrackerWorkbook(buf as ArrayBuffer);
    expect(parsed.error).toBeNull();
    expect(parsed.hasMeta).toBe(false);
    expect(parsed.courses).toHaveLength(1);
    expect(parsed.courses[0].metaCourseId).toBeNull();
    expect(parsed.courses[0].code).toBe("CSC384");

    // Unrelated workbook should be rejected
    const bad = new ExcelJS.Workbook();
    const ws = bad.addWorksheet("Sheet1");
    ws.addRow(["Budget", "Amount"]);
    ws.addRow(["Rent", 1500]);
    const badBuf = await bad.xlsx.writeBuffer();
    const badResult = await parseGradeTrackerWorkbook(badBuf as ArrayBuffer);
    expect(badResult.error).toBe("Not in the Course Manager layout");
    expect(badResult.courses).toHaveLength(0);
  });
});
