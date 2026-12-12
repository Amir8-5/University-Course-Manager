/**
 * Runs the migrations and the real Server Action SQL against Postgres (PGlite,
 * in memory) instead of a mock, so the queries, casts and migration are checked
 * by an actual database.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Course } from "@/lib/types";
import { makeCourse, makeItem } from "./fixtures";

const { holder, authMock } = vi.hoisted(() => ({
  holder: { db: null as PGlite | null },
  authMock: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({ auth: () => authMock() }));

// A stand-in for Neon's `sql` tag: same call shapes, executed by PGlite.
vi.mock("@neondatabase/serverless", () => {
  type Query = PromiseLike<unknown[]> & { run: () => Promise<unknown[]> };
  const tag = (strings: TemplateStringsArray, ...values: unknown[]): Query => {
    const text = strings.slice(1).reduce((acc, s, i) => `${acc}$${i + 1}${s}`, strings[0]);
    const run = async () => (await holder.db!.query(text, values)).rows;
    return { run, then: (onOk, onErr) => run().then(onOk, onErr) };
  };
  const transaction = async (queries: Query[]) => {
    const db = holder.db!;
    await db.exec("BEGIN");
    try {
      const results = [];
      for (const q of queries) results.push(await q.run());
      await db.exec("COMMIT");
      return results;
    } catch (err) {
      await db.exec("ROLLBACK");
      throw err;
    }
  };
  return { neon: () => Object.assign(tag, { transaction }) };
});

import { fetchCoursesAction, saveCourseAction } from "@/app/actions/db";

const migration = (name: string) => readFileSync(join(__dirname, "..", "db", "migrations", name), "utf8");

beforeEach(async () => {
  holder.db = new PGlite();
  await holder.db.exec(migration("000_initial.sql"));
  authMock.mockResolvedValue({ userId: "user_1" });
});

async function migrate() {
  await holder.db!.exec(migration("001_grading.sql"));
}

describe("001_grading migration", () => {
  it("keeps existing courses loading as before, with items in the order they were saved", async () => {
    const courseId = crypto.randomUUID();
    await holder.db!.query(
      `INSERT INTO courses (id, user_id, title, code, credit_hours, status, final_percent)
       VALUES ($1, 'user_1', 'CSC369', 'CSC369H1', 0.5, 'in_progress', NULL)`,
      [courseId],
    );
    for (const [name, score, weight] of [["Midterm", 65.5, 30], ["A1", null, 20], ["Final", 72, 50]] as const) {
      await holder.db!.query(
        `INSERT INTO grade_items (id, course_id, kind, name, score, weight) VALUES ($1, $2, 'test', $3, $4, $5)`,
        [crypto.randomUUID(), courseId, name, score, weight],
      );
    }

    await migrate();
    await migrate(); // safe to re-run

    const [course] = await fetchCoursesAction();
    expect(course).toMatchObject({ passFail: false, grading: { categories: [], schemes: [], bonusPoints: 0 } });
    expect(course.items.map((i) => [i.name, i.score, i.categoryId, i.possible, i.dueDate])).toEqual([
      ["Midterm", 65.5, null, null, null],
      ["A1", null, null, null, null],
      ["Final", 72, null, null, null],
    ]);
  });
});

describe("saving and loading", () => {
  beforeEach(migrate);

  function categorizedCourse(): Course {
    const tests = { id: crypto.randomUUID(), name: "Term tests", weight: 30, rankWeights: [20, 10] };
    const quizzes = { id: crypto.randomUUID(), name: "Quizzes", weight: 10, dropLowest: 1, aggregation: "points" as const };
    const final = makeItem({ kind: "test", name: "Final exam", weight: 60, dueDate: "2026-12-15" });
    return makeCourse({
      passFail: true,
      grading: {
        categories: [tests, quizzes],
        schemes: [{ id: crypto.randomUUID(), name: "Heavier final", weights: { [tests.id]: 20, [final.id]: 70 } }],
        finalCategoryId: final.id,
        finalExamRule: { minPercent: 40, capPercent: 47 },
        bonusPoints: 0.5,
      },
      items: [
        makeItem({ kind: "test", name: "Test 1", score: 73, categoryId: tests.id, dueDate: "2026-10-08" }),
        makeItem({ kind: "test", name: "Test 2", score: 60.5, categoryId: tests.id }),
        makeItem({ name: "Quiz 1", score: 14.5, possible: 16, categoryId: quizzes.id }),
        final,
      ],
    });
  }

  it("round-trips categories, schemes, points, due dates and item order", async () => {
    const course = categorizedCourse();
    await saveCourseAction(course);
    expect(await fetchCoursesAction()).toEqual([course]);

    // Reordering and removing items is saved as-is.
    const reordered = { ...course, items: [course.items[3], course.items[0]] };
    await saveCourseAction(reordered);
    expect((await fetchCoursesAction())[0].items).toEqual(reordered.items);
  });

  it("rejects another user's save and leaves the course untouched", async () => {
    const course = categorizedCourse();
    await saveCourseAction(course);

    authMock.mockResolvedValue({ userId: "user_2" });
    await expect(saveCourseAction({ ...course, title: "pwned", passFail: false })).rejects.toThrow("Forbidden");
    expect(await fetchCoursesAction()).toEqual([]);

    authMock.mockResolvedValue({ userId: "user_1" });
    expect(await fetchCoursesAction()).toEqual([course]);
  });

  it("loads unreadable stored grading as no categories instead of failing", async () => {
    const course = makeCourse({ items: [makeItem({ name: "A1", score: 90, weight: 10 })] });
    await saveCourseAction(course);
    await holder.db!.query(`UPDATE courses SET grading = '{"categories": "oops"}'::jsonb`);

    const [loaded] = await fetchCoursesAction();
    expect(loaded.grading.categories).toEqual([]);
    expect(loaded.items).toHaveLength(1);
  });
});
