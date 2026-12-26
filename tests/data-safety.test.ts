/** Edits must survive: nothing the store holds may be refused by the server, and deletes must stick. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fc from "fast-check";
import { effectiveItemWeight } from "@/lib/action-hub";
import { percentToGpaPointsFromScale, percentToLetterFromScale } from "@/lib/gpa-scales";
import { flushPendingScaleSaves, hasPendingScaleSaves, useGpaScaleStore } from "@/lib/gpa-store";
import { isIsoDate } from "@/lib/iso-date";
import type { Repository } from "@/lib/repository";
import { accountRepository } from "@/lib/repository";
import { flushPendingSaves, setRepository, useCoursesStore } from "@/lib/store";
import { flushPendingTaskSaves, useTasksStore } from "@/lib/task-store";
import { CourseSchema } from "@/lib/validation";
import { makeCourse, makeItem } from "./fixtures";

vi.mock("@/app/actions/db", () => ({}));

const repo = {
  load: vi.fn(),
  saveCourse: vi.fn(async () => {}),
  deleteCourse: vi.fn(async () => {}),
  saveGpaScale: vi.fn(async () => {}),
  saveTask: vi.fn(async () => {}),
  deleteTask: vi.fn(async () => {}),
};

const store = () => useCoursesStore.getState();

beforeEach(() => {
  vi.useFakeTimers();
  for (const fn of Object.values(repo)) fn.mockReset().mockResolvedValue(undefined);
  setRepository(repo as unknown as Repository);
  useCoursesStore.setState({ courses: [], ownerId: "u", loadStatus: "ready", saveStatus: "idle" });
  useTasksStore.getState().reset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(async () => {
  await Promise.all([flushPendingSaves(), flushPendingTaskSaves(), flushPendingScaleSaves()]);
  vi.useRealTimers();
  vi.restoreAllMocks();
  setRepository(accountRepository);
});

describe("deleting", () => {
  it("waits for a save already on its way, so the course can't come back", async () => {
    const order: string[] = [];
    let finishSave = () => {};
    repo.saveCourse.mockImplementation(async () => {
      await new Promise<void>((resolve) => (finishSave = resolve));
      order.push("saved");
    });
    repo.deleteCourse.mockImplementation(async () => void order.push("deleted"));

    const id = store().addCourse({ title: "A", code: "", creditHours: 1, status: "planned", term: null, finalPercent: null });
    await vi.advanceTimersByTimeAsync(0); // the save starts
    store().removeCourse(id);
    await vi.advanceTimersByTimeAsync(0);
    expect(order).toEqual([]);

    finishSave();
    await vi.advanceTimersByTimeAsync(0);
    expect(order).toEqual(["saved", "deleted"]);
  });

  it("still saves unsaved edits when the delete fails and the course comes back", async () => {
    const course = makeCourse({ title: "Old" });
    useCoursesStore.setState({ courses: [course] });
    repo.deleteCourse.mockRejectedValue(new Error("offline"));

    store().updateCourseMeta(course.id, { title: "New" });
    store().removeCourse(course.id);
    await vi.runAllTimersAsync();

    expect(store().courses[0].title).toBe("New");
    expect(repo.saveCourse).toHaveBeenCalledWith(expect.objectContaining({ title: "New" }));
  });

  it("does the same for tasks", async () => {
    const task = useTasksStore.getState().addTask({ title: "Read" });
    await vi.runAllTimersAsync();
    repo.saveTask.mockClear();
    repo.deleteTask.mockRejectedValue(new Error("offline"));

    useTasksStore.getState().updateTask(task.id, { title: "Read ch. 4" });
    useTasksStore.getState().removeTask(task.id);
    await vi.runAllTimersAsync();
    expect(repo.saveTask).toHaveBeenCalledWith(expect.objectContaining({ title: "Read ch. 4" }));
  });

  it("unlinks tasks from a deleted course when they're next saved", async () => {
    const course = makeCourse();
    useCoursesStore.setState({ courses: [course] });
    const task = useTasksStore.getState().addTask({ title: "Read", courseId: course.id });
    await vi.runAllTimersAsync();
    expect(repo.saveTask).toHaveBeenLastCalledWith(expect.objectContaining({ courseId: course.id }));

    store().removeCourse(course.id);
    useTasksStore.getState().updateTask(task.id, { status: "done" });
    await vi.runAllTimersAsync();
    expect(repo.saveTask).toHaveBeenLastCalledWith(expect.objectContaining({ courseId: null, status: "done" }));
  });
});

describe("what the store holds is always something the server accepts", () => {
  it("whatever is typed or imported", () => {
    const text = fc.string({ maxLength: 400 });
    const number = fc.oneof(fc.double(), fc.constantFrom(-5, 101, 5000, NaN, Infinity));
    fc.assert(
      fc.property(text, text, number, text, number, fc.constantFrom("2026-02-30", "2026-10-15", "soon"), (title, code, credits, name, score, dueDate) => {
        const cat = crypto.randomUUID();
        const id = store().addCourseFromImport(
          { title, code, creditHours: credits },
          {
            categories: [{ id: cat, name, weight: credits, dropLowest: score }],
            items: [makeItem({ name, score, dueDate, categoryId: cat, possible: credits })],
            schemes: [],
            finalCategoryId: null,
            finalExamRule: null,
            warnings: [],
            notes: [],
          },
        );
        store().updateCourseMeta(id, { creditHours: credits, title: `${title} ` });
        const item = store().courses.find((c) => c.id === id)!.items[0];
        store().updateGradeItem(id, item.id, { name, dueDate });

        const result = CourseSchema.safeParse(store().courses.find((c) => c.id === id));
        expect(result.error?.issues ?? []).toEqual([]);
      }),
      { numRuns: 100 },
    );
  });

  it("stops adding items and categories at the server's limits", () => {
    const course = makeCourse({ items: Array.from({ length: 500 }, () => makeItem()) });
    course.grading.categories = Array.from({ length: 100 }, () => ({ id: crypto.randomUUID(), name: "C", weight: 1 }));
    useCoursesStore.setState({ courses: [course] });
    store().addGradeItem(course.id);
    store().addCategory(course.id);
    expect(store().courses[0].items).toHaveLength(500);
    expect(store().courses[0].grading.categories).toHaveLength(100);
  });

  it("knows real dates from impossible ones", () => {
    expect(["2024-02-29", "2026-12-31"].every(isIsoDate)).toBe(true);
    expect(["2026-02-29", "2026-02-30", "2026-13-01", "2026-00-10", "2026-1-1", ""].some(isIsoDate)).toBe(false);
  });
});

describe("GPA scale", () => {
  it("saves once for a burst of edits, and reports and retries a failure", async () => {
    repo.saveGpaScale.mockRejectedValue(new Error("offline"));
    useGpaScaleStore.getState().setScaleType("4.0");
    useGpaScaleStore.getState().setScaleType("9.0");
    expect(repo.saveGpaScale).not.toHaveBeenCalled();
    expect(hasPendingScaleSaves()).toBe(true);

    await vi.runAllTimersAsync();
    expect(useGpaScaleStore.getState().saveStatus).toBe("error");

    repo.saveGpaScale.mockReset().mockResolvedValue(undefined);
    useGpaScaleStore.getState().retryFailedSaves();
    await vi.runAllTimersAsync();
    expect(repo.saveGpaScale).toHaveBeenCalledTimes(1);
    expect(repo.saveGpaScale).toHaveBeenCalledWith(expect.objectContaining({ scaleType: "9.0" }));
    expect(useGpaScaleStore.getState().saveStatus).toBe("saved");
  });

  it("finds the right row when edited cutoffs are out of order, and forgives rounding", () => {
    const grades = [
      { letter: "B", minPercent: 70, gpaPoints: 3 },
      { letter: "A", minPercent: 80, gpaPoints: 4 },
    ];
    expect(percentToLetterFromScale(85, grades)).toBe("A");
    expect(percentToGpaPointsFromScale(85, grades)).toBe(4);
    expect(percentToLetterFromScale(79.99999999999999, grades)).toBe("A");
    expect(percentToLetterFromScale(79.99, grades)).toBe("B");
    expect(percentToLetterFromScale(10, grades)).toBe("F");
  });
});

describe("what an item is worth in the Action Hub", () => {
  it("splits a category's weight over the items that count", () => {
    const cat = crypto.randomUUID();
    const course = makeCourse({ items: [1, 2, 3, 4, 5].map(() => makeItem({ categoryId: cat })) });
    course.grading.categories = [{ id: cat, name: "Quizzes", weight: 20, dropLowest: 1 }];
    expect(effectiveItemWeight(course, course.items[0])).toBe(5);

    course.grading.categories = [{ id: cat, name: "Tests", weight: 0, rankWeights: [25, 15] }];
    expect(effectiveItemWeight(course, course.items[0])).toBe(20);
  });
});
