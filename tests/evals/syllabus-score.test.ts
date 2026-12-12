import { describe, expect, it } from "vitest";
import { scoreExtraction, similarity } from "@/evals/syllabus/score";
import type { ExtractedComponent, Extraction } from "@/lib/syllabus/schema";

function component(fields: Partial<ExtractedComponent> & Pick<ExtractedComponent, "name" | "weight">): ExtractedComponent {
  return { kind: "test", count: 1, dropLowest: 0, weightsByRank: null, items: [], ...fields };
}

const phl245: Extraction = {
  components: [
    component({ name: "In-Class Tests", weight: 55, count: 4 }),
    component({ name: "Weekly Online Quizzes", weight: 10, count: 12 }),
    component({ name: "Final Exam", weight: 35 }),
  ],
  finalExam: { component: "Final Exam", minimumPercent: 40, belowMinimum: "fail", capPercent: null },
  alternativeWeightings: [],
  notes: [],
};

/** What v1 returns for PHL245: one row per item, no rules. */
const phl245v1: Extraction = {
  components: [
    ...[1, 2, 3, 4].map((n) => component({ name: `In-Class Test ${n}`, weight: 13.75 })),
    ...Array.from({ length: 12 }, (_, n) => component({ name: `Quiz ${n + 1}`, weight: 0.83 })),
    component({ name: "Final Exam", weight: 35 }),
  ],
  finalExam: null,
  alternativeWeightings: [],
  notes: [],
};

describe("similarity", () => {
  it.each([
    ["Weekly Online Quizzes", "Quizzes", 1],
    ["In-Class Test 3", "Term tests", 1],
    ["Final exam", "Final", 1],
    ["Final exam", "Midterm exam", 0.5],
    ["Participation", "Project", 0],
  ])("%s ~ %s = %s", (a, b, s) => expect(similarity(a, b)).toBe(s));
});

describe("scoreExtraction", () => {
  it("scores a perfect extraction as perfect", () => {
    const s = scoreExtraction(phl245, {}, phl245);
    expect(s).toMatchObject({ weights: 1, structure: 1, finalRule: true, schemes: null, gradeError: 0, pass: true, problems: [] });
    expect(s.components.f1).toBe(1);
  });

  it("fails v1 on PHL245: one row per item, and no 40% minimum on the final", () => {
    const s = scoreExtraction(phl245, {}, phl245v1);

    expect(s.components).toMatchObject({ expected: 3, extracted: 17, matched: 3 });
    expect(s.finalRule).toBe(false);
    // A 30% final fails the course under the syllabus but not under v1's rows.
    expect(s.gradeError).toBeGreaterThan(20);
    expect(s.pass).toBe(false);
  });

  it("is fair to v1's rows when there's no rule to miss: same items, same scores, same grade", () => {
    const noRule = { ...phl245, finalExam: null };
    const s = scoreExtraction(noRule, {}, phl245v1);
    // 12 × 0.83% is 9.96%, not 10%: too small to matter.
    expect(s.gradeError).toBeLessThan(0.01);
    expect(s.pass).toBe(true);
  });

  it("reports drops that were lost", () => {
    const expected: Extraction = {
      ...phl245,
      components: [component({ name: "Quizzes", weight: 60, count: 11, dropLowest: 3 }), component({ name: "Final Exam", weight: 40 })],
      finalExam: null,
    };
    const counted = { ...expected, components: [component({ name: "Quizzes", weight: 60, count: 8 }), component({ name: "Final Exam", weight: 40 })] };
    const s = scoreExtraction(expected, {}, counted);

    expect(s.structure).toBe(0.5);
    expect(s.problems).toContain("Quizzes: count 8, expected 11; drops 0, expected 3");
    expect(s.gradeError).toBeGreaterThan(0);
  });

  it("matches names through aliases", () => {
    const expected: Extraction = { ...phl245, components: [component({ name: "Term tests", weight: 100, count: 2 })], finalExam: null };
    const got = { ...expected, components: [component({ name: "Midterms", weight: 100, count: 2 })] };
    expect(scoreExtraction(expected, {}, got).components.matched).toBe(0);
    expect(scoreExtraction(expected, { "Term tests": ["Midterms"] }, got).components.matched).toBe(1);
  });

  it("compares alternative weightings by what they change", () => {
    const expected: Extraction = {
      components: [component({ name: "Midterm", weight: 30 }), component({ name: "Final exam", weight: 70 })],
      finalExam: null,
      alternativeWeightings: [{ name: "Final only", weights: [{ component: "Midterm", weight: 0 }, { component: "Final exam", weight: 100 }] }],
      notes: [],
    };
    // Named differently, and listing the unchanged weights too, is still the same weighting.
    const same = {
      ...expected,
      alternativeWeightings: [{ name: "Better final", weights: [{ component: "Midterm test", weight: 0 }, { component: "Final", weight: 100 }] }],
    };
    const missing = { ...expected, alternativeWeightings: [] };

    expect(scoreExtraction(expected, {}, same)).toMatchObject({ schemes: true, pass: true });
    const s = scoreExtraction(expected, {}, missing);
    expect(s.schemes).toBe(false);
    expect(s.gradeError).toBeGreaterThan(0);
  });
});
