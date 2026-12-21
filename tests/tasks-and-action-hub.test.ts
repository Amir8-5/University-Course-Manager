import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeCourse, makeItem } from "./fixtures";

vi.mock("@/app/actions/db", () => ({
  saveCourseAction: vi.fn(async () => {}),
  deleteCourseAction: vi.fn(async () => {}),
  saveGpaScaleAction: vi.fn(async () => {}),
  saveTaskAction: vi.fn(async () => {}),
  deleteTaskAction: vi.fn(async () => {}),
  loadUserDataAction: vi.fn(async () => ({ courses: [], gpaScale: null, tasks: [] })),
}));

import {
  bucketForDate,
  buildActionItems,
  effectiveItemWeight,
  formatRelativeDue,
  groupActionItems,
  toIsoDate,
} from "@/lib/action-hub";
import { GUEST_STORAGE_KEY, createBrowserRepository } from "@/lib/browser-repository";
import { accountRepository } from "@/lib/repository";
import { flushPendingSaves, setRepository, useCoursesStore } from "@/lib/store";
import { flushPendingTaskSaves, useTasksStore } from "@/lib/task-store";
import type { StudentTask } from "@/lib/types";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    removeItem: (k: string) => void data.delete(k),
    setItem: (k: string, v: string) => void data.set(k, v),
  };
}

describe("workStatus transitions in useCoursesStore", () => {
  const storage = memoryStorage();

  beforeEach(() => {
    vi.useFakeTimers();
    storage.clear();
    setRepository(createBrowserRepository(storage));
    useCoursesStore.setState({ courses: [], ownerId: "guest", loadStatus: "ready", saveStatus: "idle" });
  });

  afterEach(async () => {
    await flushPendingSaves();
    vi.useRealTimers();
    setRepository(accountRepository);
  });

  it("defaults new items to todo and auto-transitions workStatus with score edits", () => {
    useCoursesStore.getState().addCourse({
      title: "CSC369",
      code: "CSC369H1",
      creditHours: 0.5,
      status: "in_progress",
      finalPercent: null,
    });
    const courseId = useCoursesStore.getState().courses[0].id;
    useCoursesStore.getState().addGradeItem(courseId, "assignment");
    const itemId = useCoursesStore.getState().courses[0].items[0].id;
    const item = () => useCoursesStore.getState().courses[0].items[0];

    expect(item().workStatus).toBe("todo");

    // Explicit non-graded status persists when score is null.
    useCoursesStore.getState().updateGradeItem(courseId, itemId, { workStatus: "in_progress" });
    expect(item().workStatus).toBe("in_progress");

    // Entering a score automatically marks graded.
    useCoursesStore.getState().updateGradeItem(courseId, itemId, { score: 88 });
    expect(item().workStatus).toBe("graded");

    // Clearing the score reverts graded back to submitted.
    useCoursesStore.getState().updateGradeItem(courseId, itemId, { score: null });
    expect(item().workStatus).toBe("submitted");

    // Explicit workStatus alongside score overrides auto-transition.
    useCoursesStore.getState().updateGradeItem(courseId, itemId, { score: 90, workStatus: "submitted" });
    expect(item().workStatus).toBe("submitted");

    // Clearing score when not graded leaves status unchanged.
    useCoursesStore.getState().updateGradeItem(courseId, itemId, { score: null });
    expect(item().workStatus).toBe("submitted");
  });
});

describe("useTasksStore and browser repository task storage", () => {
  const storage = memoryStorage();

  beforeEach(() => {
    vi.useFakeTimers();
    storage.clear();
    setRepository(createBrowserRepository(storage));
    useCoursesStore.setState({ courses: [], ownerId: "guest", loadStatus: "ready", saveStatus: "idle" });
    useTasksStore.getState().reset();
  });

  afterEach(async () => {
    await Promise.all([flushPendingSaves(), flushPendingTaskSaves()]);
    vi.useRealTimers();
    setRepository(accountRepository);
  });

  it("adds, updates, cycles status, deletes, and persists tasks in browser storage", async () => {
    const t = useTasksStore.getState().addTask({
      title: "  Read chapter 4  ",
      dueDate: "2026-10-20",
      priority: "high",
      notes: "Pages 100-140",
    });
    expect(t.title).toBe("Read chapter 4");
    expect(t.status).toBe("todo");

    useTasksStore.getState().cycleTaskStatus(t.id);
    expect(useTasksStore.getState().tasks[0].status).toBe("in_progress");

    useTasksStore.getState().cycleTaskStatus(t.id);
    expect(useTasksStore.getState().tasks[0].status).toBe("done");

    useTasksStore.getState().cycleTaskStatus(t.id);
    expect(useTasksStore.getState().tasks[0].status).toBe("todo");

    useTasksStore.getState().updateTask(t.id, { title: "   ", priority: "low" });
    expect(useTasksStore.getState().tasks[0]).toMatchObject({ title: "Read chapter 4", priority: "low" });

    await vi.runAllTimersAsync();
    const loaded = await createBrowserRepository(storage).load();
    expect(loaded.tasks).toEqual([useTasksStore.getState().tasks[0]]);

    useTasksStore.getState().removeTask(t.id);
    await vi.runAllTimersAsync();
    expect((await createBrowserRepository(storage).load()).tasks).toEqual([]);
  });

  it("nulls task courseId when its course is deleted and preserves unreadable tasks", async () => {
    const c = makeCourse();
    const repo = createBrowserRepository(storage);
    await repo.saveCourse(c);
    const linkedTask: StudentTask = {
      id: crypto.randomUUID(),
      courseId: c.id,
      title: "Review lecture notes",
      dueDate: null,
      status: "todo",
      priority: "medium",
      notes: "",
    };
    const badTask = { id: crypto.randomUUID(), title: "" };
    storage.setItem(
      GUEST_STORAGE_KEY,
      JSON.stringify({ version: 1, courses: [c], gpaScale: null, tasks: [linkedTask, badTask] }),
    );

    await repo.deleteCourse(c.id);
    const loaded = await repo.load();
    expect(loaded.courses).toEqual([]);
    expect(loaded.tasks).toEqual([{ ...linkedTask, courseId: null }]);

    // Unreadable task wasn't dropped during write.
    const raw = JSON.parse(storage.getItem(GUEST_STORAGE_KEY)!);
    expect(raw.tasks).toHaveLength(2);
    expect(raw.tasks[1]).toEqual(badTask);
  });

  it("rolls back optimistic task removal when deletion fails", async () => {
    const failingRepo = {
      ...createBrowserRepository(storage),
      deleteTask: vi.fn(async () => {
        throw new Error("boom");
      }),
    };
    setRepository(failingRepo);
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const task = useTasksStore.getState().addTask({ title: "Keep me" });
    await vi.runAllTimersAsync();
    useTasksStore.getState().removeTask(task.id);
    await vi.runAllTimersAsync();

    expect(useTasksStore.getState().tasks).toEqual([task]);
    expect(useTasksStore.getState().saveStatus).toBe("error");
    errSpy.mockRestore();
  });
});

describe("lib/action-hub", () => {
  it("formats local ISO date, buckets dates, and formats relative due labels", () => {
    expect(toIsoDate(new Date(2026, 9, 5))).toBe("2026-10-05");

    const today = "2026-10-10";
    expect(bucketForDate("2026-10-08", today)).toBe("overdue");
    expect(bucketForDate("2026-10-10", today)).toBe("today");
    expect(bucketForDate("2026-10-11", today)).toBe("this_week");
    expect(bucketForDate("2026-10-17", today)).toBe("this_week");
    expect(bucketForDate("2026-10-18", today)).toBe("later");
    expect(bucketForDate(null, today)).toBe("no_date");

    expect(formatRelativeDue("2026-10-08", today)).toBe("Overdue 2d");
    expect(formatRelativeDue("2026-10-10", today)).toBe("Today");
    expect(formatRelativeDue("2026-10-11", today)).toBe("Tomorrow");
    expect(formatRelativeDue("2026-10-15", today)).toBe("In 5d");
    expect(formatRelativeDue(null, today)).toBe("No date");
  });

  it("computes effective weights, excludes non-active courses, and groups/sorts items", () => {
    const labsId = crypto.randomUUID();
    const active = makeCourse({
      code: "CSC369",
      title: "Operating Systems",
      status: "in_progress",
      grading: {
        categories: [{ id: labsId, name: "Labs", weight: 20, expectedCount: 4 }],
        schemes: [],
        finalCategoryId: null,
        finalExamRule: null,
        bonusPoints: 0,
      },
      items: [
        makeItem({ name: "Lab 1", categoryId: labsId, dueDate: "2026-10-12", workStatus: "todo" }),
        makeItem({ name: "Lab 2", categoryId: labsId, dueDate: "2026-10-12", score: 90, workStatus: "graded" }),
        makeItem({ name: "Midterm", weight: 25, dueDate: "2026-10-12", workStatus: "in_progress" }),
        makeItem({ name: "Overdue A1", weight: 10, dueDate: "2026-10-09", workStatus: "todo" }),
      ],
    });
    const completed = makeCourse({
      code: "CSC207",
      status: "completed",
      finalPercent: 85,
      items: [makeItem({ name: "Old Final", weight: 40, dueDate: "2026-04-20", workStatus: "graded" })],
    });

    expect(effectiveItemWeight(active, active.items[0])).toBe(5);
    expect(effectiveItemWeight(active, active.items[2])).toBe(25);

    const tasks: StudentTask[] = [
      {
        id: crypto.randomUUID(),
        courseId: active.id,
        title: "Email TA",
        dueDate: "2026-10-12",
        status: "todo",
        priority: "high",
        notes: "",
      },
      {
        id: crypto.randomUUID(),
        courseId: crypto.randomUUID(), // dangling -> treated as general
        title: "Buy notebook",
        dueDate: null,
        status: "todo",
        priority: "low",
        notes: "",
      },
    ];

    const built = buildActionItems([active, completed], tasks);
    expect(built.some((i) => i.title === "Old Final")).toBe(false);
    expect(built.find((i) => i.title === "Buy notebook")?.courseId).toBeNull();
    expect(built.find((i) => i.title === "Lab 2")?.boardColumn).toBe("done");

    const grouped = groupActionItems(built, "2026-10-10");
    expect(grouped.overdue.map((i) => i.title)).toEqual(["Overdue A1"]);
    expect(grouped.this_week.map((i) => i.title)).toEqual(["Midterm", "Lab 1", "Email TA"]);
    expect(grouped.no_date.map((i) => i.title)).toEqual(["Buy notebook"]);

    const withDone = groupActionItems(built, "2026-10-10", { showDone: true });
    expect(withDone.this_week.map((i) => i.title)).toEqual(["Midterm", "Lab 1", "Lab 2", "Email TA"]);

    const generalOnly = groupActionItems(built, "2026-10-10", { courseFilter: "general" });
    expect(generalOnly.this_week).toEqual([]);
    expect(generalOnly.no_date.map((i) => i.title)).toEqual(["Buy notebook"]);
  });
});
