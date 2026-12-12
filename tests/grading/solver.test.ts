import { describe, expect, it } from "vitest";
import { DEFAULT_4_SCALE } from "@/lib/gpa-scales";
import { gradeCourse } from "@/lib/grading/engine";
import {
  maxPossibleGrade,
  neededByLetter,
  neededOnFinal,
  neededOnRemaining,
  schemeAhead,
} from "@/lib/grading/solver";
import { termSummary } from "@/lib/grading/term";
import type { GradingCourse } from "@/lib/grading/types";
import { CSC301, CSC311, CSC369, CSC384, PHL245, withScores } from "./workbook-courses";

const PRECISION = 4;

describe("what do I need? (workbook 'What I Need' tab)", () => {
  it("CSC301: average needed on remaining work for each letter", () => {
    expect(neededOnRemaining(CSC301, 90).score).toBeCloseTo(98.58621034, PRECISION);
    expect(neededOnRemaining(CSC301, 85).score).toBeCloseTo(81.34483103, PRECISION);
    expect(neededOnRemaining(CSC301, 70).score).toBeCloseTo(29.6206931, PRECISION);
    expect(maxPossibleGrade(CSC301)).toBeCloseTo(90.409999, PRECISION);
  });

  it("CSC301: score needed on the final demo, assuming the current grade elsewhere", () => {
    // Workbook: MAX(0, (target - earned - current * (remaining - final)) / final)
    expect(neededOnFinal(CSC301, 85)?.score).toBeCloseTo(79.02816965, PRECISION);
  });

  it("CSC384: needed on the final for an A+", () => {
    expect(neededOnRemaining(CSC384, 90).score).toBeCloseTo(85.64102564, PRECISION);
    expect(neededOnFinal(CSC384, 90)?.score).toBeCloseTo(85.64102564, PRECISION);
    expect(maxPossibleGrade(CSC384)).toBeCloseTo(95.6, PRECISION);
  });

  it("CSC384: respects the 40% minimum that the workbook's formula ignores", () => {
    // The workbook says 34.36% gets a B-, but below 40% the grade is capped at 47%.
    const r = neededOnRemaining(CSC384, 70);
    expect(r.status).toBe("reachable");
    expect(r.score).toBeCloseTo(40, 6);
  });

  it("reports secured and unreachable targets", () => {
    expect(neededOnRemaining(CSC384, 45)).toEqual({ status: "secured", score: 0 });
    expect(neededOnRemaining(CSC384, 99)).toEqual({ status: "unreachable", score: null });
  });

  it("reports finished courses as met or not met", () => {
    expect(neededOnRemaining(CSC311, 80)).toEqual({ status: "nothing_remaining", score: null, met: true });
    expect(neededOnRemaining(CSC311, 85)).toMatchObject({ status: "nothing_remaining", met: false });
    expect(neededOnFinal(CSC311, 85)).toBeNull();
  });

  it("CSC369: uses whichever scheme needs the lowest final", () => {
    const course = withScores(CSC369, "final", [null]);
    // Scheme 3 weights the final 41%: (80 - 35 - 24 × 64.5667%) / 0.41
    expect(neededOnFinal(course, 80)?.score).toBeCloseTo(71.96097561, PRECISION);
  });

  it("lists every passing letter, best first", () => {
    const rows = neededByLetter(CSC301, DEFAULT_4_SCALE);
    expect(rows[0]).toMatchObject({ letter: "A+", minPercent: 90 });
    expect(rows[0].onRemaining.score).toBeCloseTo(98.58621034, PRECISION);
    expect(rows.map((r) => r.letter)).not.toContain("F");
  });
});

describe("what do I need? before anything is graded", () => {
  const ungraded = (c: GradingCourse): GradingCourse => ({
    ...c,
    assessments: c.assessments.map((a) => ({ ...a, earned: null })),
  });

  it.each([
    ["CSC384", CSC384],
    ["CSC301", CSC301],
    ["CSC369", CSC369],
  ])("%s: needs each letter's threshold on everything, and has no current grade to project the final from", (_, c) => {
    const course = ungraded(c);
    expect(gradeCourse(course).grade).toBeNull();

    const rows = neededByLetter(course, DEFAULT_4_SCALE);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      // Not "unreachable": the other remaining work isn't assumed to score 0%.
      expect(r.onFinal).toBeNull();
      expect(r.onRemaining.status).toBe("reachable");
      expect(r.onRemaining.score).toBeCloseTo(r.minPercent, PRECISION);
    }
  });

  it("still projects from an explicit assumption", () => {
    // 61% of the grade at 90%, then (90 - 54.9) / 0.39 on the 39% final.
    expect(neededOnFinal(ungraded(CSC384), 90, 90)?.score).toBeCloseTo(90, PRECISION);
    // At 80% elsewhere an A+ needs (90 - 48.8) / 0.39 = 105.6% on the final.
    expect(neededOnFinal(ungraded(CSC384), 90, 80)).toEqual({ status: "unreachable", score: null });
  });

  it("answers for a final that's the only work left, since nothing else needs assuming", () => {
    const course: GradingCourse = {
      categories: [{ id: "final", name: "Final", weight: 100 }],
      assessments: [{ id: "f", categoryId: "final", name: "Final", earned: null }],
      finalCategoryId: "final",
    };
    expect(neededOnFinal(course, 70)?.score).toBeCloseTo(70, PRECISION);
  });
});

describe("which scheme is ahead", () => {
  it("CSC369 before the final: scheme 3 would count at the current average", () => {
    const ahead = schemeAhead(withScores(CSC369, "final", [null]));
    // Every remaining point at 83.65%: 35 + 24 × 64.5667% + 41 × 83.65% under scheme 3.
    expect(ahead).toEqual({
      name: "Midterms 12% each, final 41%",
      grade: expect.closeTo(84.790923, PRECISION),
      inUseGrade: expect.closeTo(83.6461538, PRECISION),
    });
  });

  it("is null with one scheme or once everything is graded", () => {
    expect(schemeAhead(CSC384)).toBeNull();
    expect(schemeAhead(CSC369)).toBeNull();
  });
});

describe("term and cumulative GPA (workbook 'Overall' tab)", () => {
  const grade = (c: Parameters<typeof gradeCourse>[0]) => gradeCourse(c).grade;
  const term = [
    { credits: 0.5, grade: grade(CSC301) },
    { credits: 0.5, grade: grade(CSC311) },
    { credits: 0.5, grade: grade(CSC369) },
    { credits: 0.5, grade: grade(CSC384) },
    { credits: 0.5, grade: grade(PHL245), passFail: true },
  ];

  it("skips pass/fail courses and weights by credits", () => {
    const s = termSummary(term, DEFAULT_4_SCALE, { credits: 10, gpa: 3.64 });

    expect(s.credits).toBe(2);
    expect(s.gpa).toBeCloseTo(3.85, 10);
    expect(s.averagePercent).toBeCloseTo(84.8689594, PRECISION);
    expect(s.cumulative?.credits).toBe(12);
    expect(s.cumulative?.gpa).toBeCloseTo(3.675, 10);
  });

  it("counts an outright fail as zero points", () => {
    const s = termSummary([{ credits: 1, grade: 75, failsCourse: true }], DEFAULT_4_SCALE);
    expect(s.gpa).toBe(0);
  });
});
