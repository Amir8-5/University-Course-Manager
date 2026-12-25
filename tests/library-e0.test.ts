import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { emptyGrading, gradeCourseModel } from "../lib/grading/course";
import { codePrefix, isCodeQuery, normalizeCode } from "../lib/library/code";
import { detectFromFileName, detectFromText } from "../lib/library/detect";
import { applyImport } from "../lib/syllabus/apply";
import { withFreshIds } from "../lib/syllabus/fresh-ids";
import type { CourseImport } from "../lib/syllabus/to-course";
import {
  DEFAULT_UNIVERSITY_ID,
  filterUniversities,
  getUniversity,
  UNIVERSITIES,
  UNIVERSITY_IDS,
} from "../lib/universities";

describe("universities", () => {
  it("lists UofT first as the default with unique lowercase slug ids", () => {
    expect(UNIVERSITIES[0].id).toBe("uoft");
    expect(DEFAULT_UNIVERSITY_ID).toBe("uoft");
    expect(UNIVERSITIES.length).toBeGreaterThanOrEqual(20);

    const seen = new Set<string>();
    for (const u of UNIVERSITIES) {
      expect(u.id).toMatch(/^[a-z][a-z0-9]*$/);
      expect(seen.has(u.id)).toBe(false);
      seen.add(u.id);
    }
    expect(UNIVERSITY_IDS.length).toBe(UNIVERSITIES.length);
  });

  it("filters by name, short name and aliases", () => {
    expect(filterUniversities("U of T").map((u) => u.id)).toContain("uoft");
    expect(filterUniversities("uw").map((u) => u.id)).toContain("uwaterloo");
    expect(filterUniversities("Ryerson").map((u) => u.id)).toContain("tmu");
    expect(getUniversity("nonexistent").id).toBe("uoft");
  });
});

describe("course codes", () => {
  it("normalizes punctuation, spaces and casing up to 16 chars", () => {
    expect(normalizeCode("csc 384h1")).toBe("CSC384H1");
    expect(normalizeCode("cs-246 / lab.1")).toBe("CS246LAB1");
    expect(normalizeCode("abcdefghijklmnopqrstuvwxyz")).toHaveLength(16);
  });

  it("strips UofT campus/term suffixes for prefixes", () => {
    expect(codePrefix("CSC384H1", "uoft")).toBe("CSC384");
    expect(codePrefix("csc 384h5", "uoft")).toBe("CSC384");
    expect(codePrefix("CSCA08H3", "uoft")).toBe("CSCA08");
    expect(codePrefix("MAT137Y1", "uoft")).toBe("MAT137");
    expect(codePrefix("CSC384", "uoft")).toBe("CSC384");
  });

  it("keeps full normalized code for other universities without a prefix rule", () => {
    expect(codePrefix("CS 246", "uwaterloo")).toBe("CS246");
    expect(codePrefix("MATH 1A03", "mcmaster")).toBe("MATH1A03");
  });

  it("distinguishes code queries from title queries", () => {
    expect(isCodeQuery("CSC384")).toBe(true);
    expect(isCodeQuery("CS2")).toBe(true);
    expect(isCodeQuery("Artificial Intelligence")).toBe(false);
    expect(isCodeQuery("operating")).toBe(false);
  });
});

describe("course detection", () => {
  it("detects code and title from file names", () => {
    expect(detectFromFileName("CSC384H1_Syllabus_F26.pdf", "uoft")).toEqual({
      code: "CSC384H1",
      title: null,
    });
    expect(detectFromFileName("CSC369H1-Operating_Systems_Course_Outline_Fall_2026.pdf", "uoft")).toEqual({
      code: "CSC369H1",
      title: "Operating Systems",
    });
    expect(detectFromFileName("CS 246 - Object-Oriented Software Development.pdf", "uwaterloo")).toEqual({
      code: "CS246",
      title: "Object Oriented Software Development",
    });
  });

  it("picks the most frequent code, earliest on a tie, and strips noise", () => {
    const text = [
      "CSC384H1: Introduction to Artificial Intelligence — Syllabus Fall 2026",
      "Welcome to CSC384H1. Contact the CSC384H1 staff.",
      "Prerequisite: CSC263H1.",
    ].join("\n");
    expect(detectFromText(text, "uoft")).toEqual({
      code: "CSC384H1",
      title: "Introduction to Artificial Intelligence",
    });

    const tie = "MAT137Y1 Calculus\nSee also STA130H1.";
    expect(detectFromText(tie, "uoft").code).toBe("MAT137Y1");
  });

  it("runs cleanly on all syllabus eval fixtures without throwing", () => {
    const casesDir = join(__dirname, "..", "evals", "syllabus", "cases");
    const dirs = readdirSync(casesDir);
    expect(dirs.length).toBeGreaterThan(0);
    for (const dir of dirs) {
      const text = readFileSync(join(casesDir, dir, "syllabus.txt"), "utf8");
      const detected = detectFromText(text, "uoft");
      if (detected.code !== null) {
        expect(detected.code).toMatch(/^[A-Z0-9]{4,16}$/);
      }
      if (detected.title !== null) {
        expect(detected.title.length).toBeLessThanOrEqual(80);
      }
    }
  });
});

describe("withFreshIds", () => {
  it("leaves no old id behind and produces the exact same grade as the original", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 4 }),
        fc.integer({ min: 1, max: 4 }),
        fc.boolean(),
        fc.boolean(),
        (numCats, itemsPerCat, hasFinal, hasScheme) => {
          let seq = 0;
          const makeOld = () => `old-${++seq}`;
          const categories = Array.from({ length: numCats }, (_, ci) => ({
            id: makeOld(),
            name: `Cat ${ci}`,
            weight: Math.floor(100 / numCats),
          }));
          const items = categories.flatMap((cat, ci) =>
            Array.from({ length: itemsPerCat }, (_, ii) => ({
              id: makeOld(),
              kind: "assignment" as const,
              name: `Item ${ci}-${ii}`,
              score: 70 + ((ci * 7 + ii * 5) % 30),
              weight: 0,
              categoryId: cat.id,
              possible: 100,
              dueDate: null,
              workStatus: "graded" as const,
            })),
          );
          const schemes = hasScheme
            ? [
                {
                  id: makeOld(),
                  name: "Alt",
                  weights: Object.fromEntries(categories.map((c) => [c.id, Math.max(0, c.weight + 1)])),
                },
              ]
            : [];
          const imp: CourseImport = {
            categories,
            items,
            schemes,
            finalCategoryId: hasFinal ? categories[categories.length - 1].id : null,
            finalExamRule: hasFinal ? { minPercent: 40, capPercent: 49 } : null,
            warnings: [],
            notes: [],
          };

          const oldIds = new Set([
            ...categories.map((c) => c.id),
            ...items.map((i) => i.id),
            ...schemes.map((s) => s.id),
          ]);

          let freshSeq = 0;
          const fresh = withFreshIds(imp, () => `00000000-0000-4000-8000-${String(++freshSeq).padStart(12, "0")}`);

          for (const c of fresh.categories) expect(oldIds.has(c.id)).toBe(false);
          for (const i of fresh.items) {
            expect(oldIds.has(i.id)).toBe(false);
            if (i.categoryId) expect(oldIds.has(i.categoryId)).toBe(false);
          }
          for (const s of fresh.schemes) {
            expect(oldIds.has(s.id)).toBe(false);
            for (const key of Object.keys(s.weights)) expect(oldIds.has(key)).toBe(false);
          }
          if (fresh.finalCategoryId) expect(oldIds.has(fresh.finalCategoryId)).toBe(false);

          const base = { items: [], grading: emptyGrading() };
          const a = applyImport(base, imp, "replace");
          const b = applyImport(base, fresh, "replace");

          const gradeA = gradeCourseModel(a);
          const gradeB = gradeCourseModel(b);
          expect(gradeB.grade).toBeCloseTo(gradeA.grade ?? 0, 6);
          expect(gradeB.weightGraded).toBeCloseTo(gradeA.weightGraded, 6);
        },
      ),
      { numRuns: 50 },
    );
  });
});
