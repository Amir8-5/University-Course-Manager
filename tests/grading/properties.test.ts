import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { gradeCategory, gradeCourse } from "@/lib/grading/engine";
import { neededOnRemaining, project } from "@/lib/grading/solver";
import type { Assessment, Category, GradingCourse } from "@/lib/grading/types";

/** Random but valid courses: 1–4 categories, 1–6 items each, some ungraded, optional drops, schemes and a final rule. */
const courseArb: fc.Arbitrary<GradingCourse> = fc
  .array(
    fc.record({
      weight: fc.integer({ min: 1, max: 40 }),
      dropLowest: fc.integer({ min: 0, max: 2 }),
      rankWeights: fc.option(fc.array(fc.integer({ min: 0, max: 20 }), { minLength: 1, maxLength: 3 }), { nil: undefined }),
      scores: fc.array(fc.option(fc.integer({ min: 0, max: 100 }), { nil: null }), { minLength: 1, maxLength: 6 }),
    }),
    { minLength: 1, maxLength: 4 },
  )
  .chain((cats) =>
    fc
      .record({
        schemeWeights: fc.array(fc.array(fc.integer({ min: 1, max: 40 }), { minLength: cats.length, maxLength: cats.length }), { maxLength: 2 }),
        rule: fc.option(fc.record({ minPercent: fc.integer({ min: 0, max: 60 }), cap: fc.option(fc.integer({ min: 30, max: 60 }), { nil: null }) }), { nil: null }),
      })
      .map(({ schemeWeights, rule }) => {
        const categories: Category[] = cats.map((c, i) => ({
          id: `c${i}`,
          name: `C${i}`,
          weight: c.weight,
          dropLowest: c.dropLowest,
          rankWeights: c.rankWeights,
        }));
        const assessments: Assessment[] = cats.flatMap((c, i) =>
          c.scores.map((earned, j) => ({ id: `c${i}-${j}`, categoryId: `c${i}`, name: `${i}.${j}`, earned })),
        );
        return {
          categories,
          assessments,
          schemes: schemeWeights.map((ws, k) => ({
            id: `s${k}`,
            name: `S${k}`,
            weights: Object.fromEntries(ws.map((w, i) => [`c${i}`, w])),
          })),
          finalCategoryId: rule ? `c${cats.length - 1}` : null,
          finalExamRule: rule ? { minPercent: rule.minPercent, capPercent: rule.cap } : null,
        };
      }),
  );

const effective = (c: GradingCourse) => {
  const r = gradeCourse(c);
  return r.failsCourse ? 0 : (r.grade ?? 0);
};

describe("grading engine properties", () => {
  it("raising any graded score never lowers the course grade", () => {
    fc.assert(
      fc.property(courseArb, fc.nat(), fc.integer({ min: 1, max: 100 }), (course, pick, bump) => {
        const graded = course.assessments.filter((a) => a.earned !== null);
        fc.pre(graded.length > 0);
        const target = graded[pick % graded.length];
        const raised = {
          ...course,
          assessments: course.assessments.map((a) =>
            a.id === target.id ? { ...a, earned: Math.min(100, (a.earned as number) + bump) } : a,
          ),
        };
        expect(effective(raised)).toBeGreaterThanOrEqual(effective(course) - 1e-9);
      }),
    );
  });

  it("stays within 0–100% when every score does", () => {
    fc.assert(
      fc.property(courseArb, (course) => {
        const g = gradeCourse(course).grade;
        if (g !== null) {
          expect(g).toBeGreaterThanOrEqual(-1e-9);
          expect(g).toBeLessThanOrEqual(100 + 1e-9);
        }
      }),
    );
  });

  it("alternative schemes change nothing until everything is graded, then the best one counts", () => {
    fc.assert(
      fc.property(courseArb, (course) => {
        const schemes = course.schemes ?? [];
        fc.pre(schemes.length === 2);
        const r = gradeCourse(course);
        const only = (i: number) => gradeCourse({ ...course, schemes: [schemes[i]] });
        if (!r.fullyGraded) {
          const first = only(0);
          if (first.grade === null) expect(r.grade).toBeNull();
          else expect(r.grade).toBeCloseTo(first.grade, 9);
          expect(r.failsCourse).toBe(first.failsCourse);
        } else {
          expect(r.grade).toBeCloseTo(Math.max(only(0).grade!, only(1).grade!), 9);
        }
      }),
    );
  });

  it("doesn't depend on the order assessments are listed in, apart from ties", () => {
    fc.assert(
      fc.property(courseArb, (course) => {
        const reversed = { ...course, assessments: [...course.assessments].reverse() };
        const a = gradeCourse(course).grade;
        const b = gradeCourse(reversed).grade;
        if (a === null) expect(b).toBeNull();
        else expect(b).toBeCloseTo(a, 9);
      }),
    );
  });

  it("dropping the lowest scores never lowers a fully graded category's average", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 100 }), { minLength: 2, maxLength: 10 }),
        fc.integer({ min: 1, max: 5 }),
        (scores, drop) => {
          fc.pre(drop < scores.length);
          const items = scores.map((earned, i) => ({ id: `${i}`, categoryId: "q", name: `${i}`, earned }));
          const base: Category = { id: "q", name: "Q", weight: 10 };
          const without = gradeCategory(base, items, 10).average!;
          const withDrops = gradeCategory({ ...base, dropLowest: drop }, items, 10).average!;
          expect(withDrops).toBeGreaterThanOrEqual(without - 1e-9);
        },
      ),
    );
  });

  it("the needed score is exactly the threshold: it reaches the target and anything lower doesn't", () => {
    fc.assert(
      fc.property(courseArb, fc.integer({ min: 1, max: 100 }), (course, target) => {
        const needed = neededOnRemaining(course, target);
        fc.pre(needed.status === "reachable");
        const at = (s: number) => {
          const r = project(course, () => s);
          return r.failsCourse ? 0 : (r.grade ?? 0);
        };
        expect(at(needed.score)).toBeGreaterThanOrEqual(target - 1e-6);
        expect(at(Math.max(0, needed.score - 0.01))).toBeLessThan(target);
      }),
    );
  });
});
