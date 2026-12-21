/**
 * Runs the migrations and the real Server Action SQL against Postgres (PGlite,
 * in memory) instead of a mock, so the queries, casts and migration are checked
 * by an actual database.
 */
import { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Course } from "@/lib/types";
import { makeCourse, makeItem } from "./fixtures";
import { migration, pglite as holder } from "./pglite-neon";

const { authMock } = vi.hoisted(() => ({ authMock: vi.fn() }));

vi.mock("@clerk/nextjs/server", () => ({ auth: () => authMock() }));
vi.mock("@neondatabase/serverless", async () => (await import("./pglite-neon")).neonOnPGlite());

import {
  deleteCourseAction,
  deleteTaskAction,
  fetchCoursesAction,
  fetchGpaScaleAction,
  fetchTasksAction,
  loadUserDataAction,
  saveCourseAction,
  saveGpaScaleAction,
  saveTaskAction,
} from "@/app/actions/db";
import type { StudentTask } from "@/lib/types";
import { defaultsForScaleType } from "@/lib/gpa-scales";

beforeEach(async () => {
  holder.db = new PGlite();
  await holder.db.exec(migration("000_initial.sql"));
  authMock.mockResolvedValue({ userId: "user_1" });
});

async function migrate() {
  await holder.db!.exec(migration("001_grading.sql"));
  await holder.db!.exec(migration("003_generalize_core.sql"));
  await holder.db!.exec(migration("004_tasks_and_work_status.sql"));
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
    expect(course).toMatchObject({
      passFail: false,
      term: null,
      grading: { categories: [], schemes: [], bonusPoints: 0 },
    });
    expect(course.items.map((i) => [i.name, i.score, i.categoryId, i.possible, i.dueDate, i.workStatus])).toEqual([
      ["Midterm", 65.5, null, null, null, "graded"],
      ["A1", null, null, null, null, "todo"],
      ["Final", 72, null, null, null, "graded"],
    ]);
  });
});

describe("003_generalize_core migration", () => {
  it("is idempotent, keeps legacy rows with term null, and round-trips new scales and priorRecord", async () => {
    const legacyId = crypto.randomUUID();
    await holder.db!.exec(migration("001_grading.sql"));
    await holder.db!.query(
      `INSERT INTO courses (id, user_id, title, code, credit_hours, status, final_percent)
       VALUES ($1, 'user_1', 'Legacy', 'LEG101', 0.5, 'completed', 82)`,
      [legacyId],
    );
    await holder.db!.query(
      `INSERT INTO user_settings (user_id, gpa_scale_type, gpa_grades)
       VALUES ('user_1', '4.0', $1::jsonb)`,
      [JSON.stringify(defaultsForScaleType("4.0"))],
    );

    await holder.db!.exec(migration("003_generalize_core.sql"));
    await holder.db!.exec(migration("003_generalize_core.sql")); // idempotent
    await holder.db!.exec(migration("004_tasks_and_work_status.sql"));

    const [legacy] = await fetchCoursesAction();
    expect(legacy.term).toBeNull();
    expect(await fetchGpaScaleAction()).toEqual({
      scaleType: "4.0",
      grades: defaultsForScaleType("4.0"),
      priorRecord: null,
    });

    const planned = makeCourse({ status: "planned", term: "Winter 2027", finalPercent: null });
    await saveCourseAction(planned);
    const loaded = await fetchCoursesAction();
    expect(loaded.find((c) => c.id === planned.id)).toMatchObject({
      status: "planned",
      term: "Winter 2027",
      finalPercent: null,
    });

    const scale12 = defaultsForScaleType("12.0");
    await saveGpaScaleAction("12.0", scale12, { credits: 10.5, gpa: 9.8 });
    expect(await fetchGpaScaleAction()).toEqual({
      scaleType: "12.0",
      grades: scale12,
      priorRecord: { credits: 10.5, gpa: 9.8 },
    });

    const scale100 = defaultsForScaleType("100");
    await saveGpaScaleAction("100", scale100, { credits: 5, gpa: 84.5 });
    expect(await fetchGpaScaleAction()).toEqual({
      scaleType: "100",
      grades: scale100,
      priorRecord: { credits: 5, gpa: 84.5 },
    });

    await saveGpaScaleAction("4.0-us", defaultsForScaleType("4.0-us"), null);
    expect(await fetchGpaScaleAction()).toEqual({
      scaleType: "4.0-us",
      grades: defaultsForScaleType("4.0-us"),
      priorRecord: null,
    });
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

describe("004_tasks_and_work_status migration", () => {
  it("is idempotent, backfills scored items to graded, and manages task ownership and course deletion", async () => {
    const courseId = crypto.randomUUID();
    await holder.db!.exec(migration("001_grading.sql"));
    await holder.db!.exec(migration("003_generalize_core.sql"));
    await holder.db!.query(
      `INSERT INTO courses (id, user_id, title, code, credit_hours, status, final_percent)
       VALUES ($1, 'user_1', 'CSC369', 'CSC369H1', 0.5, 'in_progress', NULL)`,
      [courseId],
    );
    await holder.db!.query(
      `INSERT INTO grade_items (id, course_id, kind, name, score, weight)
       VALUES ($1, $2, 'test', 'Midterm', 77, 25), ($3, $2, 'assignment', 'A1', NULL, 15)`,
      [crypto.randomUUID(), courseId, crypto.randomUUID()],
    );

    await holder.db!.exec(migration("004_tasks_and_work_status.sql"));
    await holder.db!.exec(migration("004_tasks_and_work_status.sql")); // idempotent

    const [backfilled] = await fetchCoursesAction();
    expect(backfilled.items.map((i) => [i.name, i.workStatus])).toEqual([
      ["Midterm", "graded"],
      ["A1", "todo"],
    ]);

    const task: StudentTask = {
      id: crypto.randomUUID(),
      courseId,
      title: "Study ch 5",
      dueDate: "2026-10-12",
      status: "in_progress",
      priority: "high",
      notes: "Focus on paging",
    };
    const generalTask: StudentTask = {
      id: crypto.randomUUID(),
      courseId: null,
      title: "Register for winter term",
      dueDate: null,
      status: "todo",
      priority: "low",
      notes: "",
    };

    await saveTaskAction(task);
    await saveTaskAction(generalTask);
    expect(await fetchTasksAction()).toEqual([task, generalTask]);

    const loadedAll = await loadUserDataAction();
    expect(loadedAll.tasks).toEqual([task, generalTask]);
    expect(loadedAll.courses).toHaveLength(1);

    // Another user cannot overwrite user_1's task or attach a task to user_1's course.
    authMock.mockResolvedValue({ userId: "user_2" });
    await expect(saveTaskAction({ ...task, title: "pwned" })).rejects.toThrow("Forbidden");
    await expect(
      saveTaskAction({ ...generalTask, id: crypto.randomUUID(), courseId }),
    ).rejects.toThrow("Forbidden");
    expect(await fetchTasksAction()).toEqual([]);

    // Deleting user_1's course sets course_id to null on linked tasks instead of deleting them.
    authMock.mockResolvedValue({ userId: "user_1" });
    await deleteCourseAction(courseId);
    const afterCourseDelete = await fetchTasksAction();
    expect(afterCourseDelete.find((t) => t.id === task.id)?.courseId).toBeNull();

    await deleteTaskAction(generalTask.id);
    expect(await fetchTasksAction()).toHaveLength(1);
  });
});
