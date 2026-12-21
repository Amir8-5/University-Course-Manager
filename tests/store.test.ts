import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Course } from "@/lib/types";
import { makeCourse, makeItem } from "./fixtures";

vi.mock("@/app/actions/db", () => ({
  saveCourseAction: vi.fn(async () => {}),
  deleteCourseAction: vi.fn(async () => {}),
  saveTaskAction: vi.fn(async () => {}),
  deleteTaskAction: vi.fn(async () => {}),
}));

import { saveCourseAction } from "@/app/actions/db";
import { flushPendingSaves, useCoursesStore } from "@/lib/store";
import { currentGradePercent } from "@/lib/grades";
import { CourseSchema } from "@/lib/validation";
import { toCourseImport } from "@/lib/syllabus/to-course";

const save = vi.mocked(saveCourseAction);

function course(overrides: Partial<Course> = {}): Course {
  return makeCourse({
    title: "CSC311",
    code: "CSC311H1",
    creditHours: 0.5,
    status: "in_progress",
    finalPercent: null,
    items: [
      makeItem({ kind: "test", name: "Midterm", score: 80, weight: 30 }),
      makeItem({ kind: "assignment", name: "A1", score: 90, weight: 20 }),
      makeItem({ kind: "test", name: "Final", score: null, weight: 50 }),
    ],
    ...overrides,
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  useCoursesStore.setState({ courses: [], ownerId: "user_1", loadStatus: "ready", saveStatus: "idle" });
  save.mockClear();
});

afterEach(async () => {
  await flushPendingSaves();
  vi.useRealTimers();
});

describe("course status", () => {
  it("keeps grade items when a course is marked completed and pre-fills the calculated final %", () => {
    const c = course();
    useCoursesStore.setState({ courses: [c] });

    useCoursesStore.getState().updateCourseMeta(c.id, { status: "completed" });

    const updated = useCoursesStore.getState().courses[0];
    expect(updated.status).toBe("completed");
    expect(updated.items).toHaveLength(3);
    // (80*30 + 90*20) / 50 = 84
    expect(updated.finalPercent).toBe(84);
  });

  it("brings the items back when switched to in progress again", () => {
    const c = course();
    useCoursesStore.setState({ courses: [c] });
    const { updateCourseMeta } = useCoursesStore.getState();

    updateCourseMeta(c.id, { status: "completed" });
    updateCourseMeta(c.id, { status: "in_progress" });

    const updated = useCoursesStore.getState().courses[0];
    expect(updated.items.map((i) => i.name)).toEqual(["Midterm", "A1", "Final"]);
    expect(updated.finalPercent).toBeNull();
  });
});

describe("saving", () => {
  it("sends one save for a burst of keystrokes instead of one per keystroke", async () => {
    const c = course();
    useCoursesStore.setState({ courses: [c] });
    const itemId = c.items[0].id;
    const name = "Midterm 1 (two-stage, group part)";

    for (let i = 1; i <= name.length; i++) {
      useCoursesStore.getState().updateGradeItem(c.id, itemId, { name: name.slice(0, i) });
      await vi.advanceTimersByTimeAsync(50);
    }
    expect(save).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0].items[0].name).toBe(name);
    expect(useCoursesStore.getState().saveStatus).toBe("saved");
  });
});

describe("categories", () => {
  const state = () => useCoursesStore.getState();
  const only = () => state().courses[0];

  it("builds a categorized course the server accepts", () => {
    const c = course({ items: [] });
    useCoursesStore.setState({ courses: [c] });

    state().addCategory(c.id);
    const quizzes = only().grading.categories[0];
    state().updateCategory(c.id, quizzes.id, { name: "Quizzes", weight: 40, dropLowest: 1 });
    for (const [earned, possible] of [[9, 10], [5, 10], [18, 20]]) {
      state().addGradeItem(c.id, "assignment", quizzes.id);
      const item = only().items.at(-1)!;
      state().updateGradeItem(c.id, item.id, { name: "Quiz", score: earned, possible, dueDate: "2026-11-02" });
    }
    state().addGradeItem(c.id, "test");
    state().updateGradeItem(c.id, only().items.at(-1)!.id, { name: "Final", weight: 60 });

    expect(only().items.map((i) => i.categoryId)).toEqual([quizzes.id, quizzes.id, quizzes.id, null]);
    expect(currentGradePercent(only())).toBe(90); // 5/10 dropped: (90% + 90%) / 2
    expect(CourseSchema.safeParse(only()).success).toBe(true);
  });

  it("keeps edits within what the server accepts", () => {
    const c = course();
    useCoursesStore.setState({ courses: [c] });
    const id = c.items[0].id;

    state().updateGradeItem(c.id, id, {
      score: -5,
      possible: 0,
      dueDate: "next week",
      categoryId: crypto.randomUUID(),
    });

    expect(only().items[0]).toMatchObject({ score: 0, possible: null, dueDate: null, categoryId: null });
    expect(CourseSchema.safeParse(only()).success).toBe(true);
  });

  it("deleting a category removes its items and anything pointing at it", () => {
    const c = course();
    useCoursesStore.setState({ courses: [c] });
    state().addCategory(c.id);
    const cat = only().grading.categories[0];
    state().updateGradeItem(c.id, c.items[0].id, { categoryId: cat.id });
    useCoursesStore.setState({
      courses: [{ ...only(), grading: { ...only().grading, finalCategoryId: cat.id } }],
    });

    state().removeCategory(c.id, cat.id);

    expect(only().grading.categories).toEqual([]);
    expect(only().grading.finalCategoryId).toBeNull();
    expect(only().items.map((i) => i.name)).toEqual(["A1", "Final"]);
    expect(CourseSchema.safeParse(only()).success).toBe(true);
  });
});

describe("grading rules", () => {
  it("keeps rules within what the server accepts and drops ones that point nowhere", () => {
    const c = course();
    useCoursesStore.setState({ courses: [c] });
    const final = c.items[2];

    useCoursesStore.getState().updateGrading(c.id, {
      finalCategoryId: final.id,
      finalExamRule: { minPercent: 140, capPercent: -3 },
      bonusPoints: -1,
      schemes: [{ id: crypto.randomUUID(), name: "Alt", weights: { [final.id]: 250, [crypto.randomUUID()]: 10 } }],
    });

    const { grading } = useCoursesStore.getState().courses[0];
    expect(grading.finalExamRule).toEqual({ minPercent: 100, capPercent: 0 });
    expect(grading.bonusPoints).toBe(0);
    expect(grading.schemes[0].weights).toEqual({ [final.id]: 100 });
    expect(CourseSchema.safeParse(useCoursesStore.getState().courses[0]).success).toBe(true);
  });

  it("marks a course pass/fail", () => {
    const c = course();
    useCoursesStore.setState({ courses: [c] });
    useCoursesStore.getState().updateCourseMeta(c.id, { passFail: true });
    expect(useCoursesStore.getState().courses[0].passFail).toBe(true);
  });
});

describe("syllabus import", () => {
  const state = () => useCoursesStore.getState();
  const only = () => state().courses[0];
  const imp = () =>
    toCourseImport({
      components: [
        { name: "Quizzes", kind: "test", weight: 40, count: 5, dropLowest: 1, weightsByRank: null, items: [] },
        { name: "Final exam", kind: "test", weight: 60, count: 1, dropLowest: 0, weightsByRank: null, items: [] },
      ],
      finalExam: { component: "Final exam", minimumPercent: 40, belowMinimum: "fail", capPercent: null },
      alternativeWeightings: [],
      notes: [],
    });

  it("replaces a course's grading with the syllabus's and saves it", () => {
    const c = course();
    useCoursesStore.setState({ courses: [c] });

    expect(state().importSyllabus(c.id, imp(), "replace")).toBeNull();

    expect(only().grading.categories.map((cat) => [cat.name, cat.dropLowest, cat.expectedCount])).toEqual([["Quizzes", 1, 5]]);
    expect(only().items.map((i) => i.name)).toEqual(["Quiz 1", "Quiz 2", "Quiz 3", "Quiz 4", "Quiz 5", "Final exam"]);
    expect(only().grading.finalExamRule).toEqual({ minPercent: 40, capPercent: null });
    expect(CourseSchema.safeParse(only()).success).toBe(true);
    vi.runAllTimers();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("refuses completed courses and imports the server would reject, leaving the course alone", () => {
    const done = course({ status: "completed", finalPercent: 80 });
    useCoursesStore.setState({ courses: [done] });
    expect(state().importSyllabus(done.id, imp(), "replace")).toBe("Only courses in progress can be edited.");

    const full = course({ items: Array.from({ length: 497 }, () => makeItem({ name: "Lab" })) });
    useCoursesStore.setState({ courses: [full] });
    expect(state().importSyllabus(full.id, imp(), "append")).toMatch(/at most 500 items/);
    expect(only()).toBe(full);
    vi.runAllTimers();
    expect(save).not.toHaveBeenCalled();
  });
});

describe("loading", () => {
  it("keeps courses created before the server response arrived", () => {
    const remote = course({ title: "From server" });
    const local = course({ title: "Added while loading" });
    useCoursesStore.setState({ courses: [local], loadStatus: "loading" });

    useCoursesStore.getState().hydrate([remote]);

    const { courses, loadStatus } = useCoursesStore.getState();
    expect(courses.map((c) => c.title)).toEqual(["From server", "Added while loading"]);
    expect(loadStatus).toBe("ready");
  });

  it("drops the previous user's courses when a different user signs in", () => {
    useCoursesStore.setState({ courses: [course()], ownerId: "user_1" });

    useCoursesStore.getState().startLoading("user_2");

    expect(useCoursesStore.getState().courses).toEqual([]);
    expect(useCoursesStore.getState().loadStatus).toBe("loading");
  });
});
