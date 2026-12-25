/** Tests for the natural-language command parser, atomic quick-grade store support, and CommandPalette SSR. */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/actions/db", () => ({
  saveCourseAction: vi.fn(async () => {}),
  deleteCourseAction: vi.fn(async () => {}),
  saveGpaScaleAction: vi.fn(async () => {}),
  saveTaskAction: vi.fn(async () => {}),
  deleteTaskAction: vi.fn(async () => {}),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}));

vi.mock("@/lib/store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/store")>();
  const hook = <T,>(selector?: (s: ReturnType<typeof actual.useCoursesStore.getState>) => T) => {
    const state = actual.useCoursesStore.getState();
    return selector ? selector(state) : state;
  };
  return { ...actual, useCoursesStore: Object.assign(hook, actual.useCoursesStore) };
});

vi.mock("@/lib/task-store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/task-store")>();
  const hook = <T,>(selector?: (s: ReturnType<typeof actual.useTasksStore.getState>) => T) => {
    const state = actual.useTasksStore.getState();
    return selector ? selector(state) : state;
  };
  return { ...actual, useTasksStore: Object.assign(hook, actual.useTasksStore) };
});

import { CommandPalette } from "@/components/CommandPalette";
import {
  hasGradePrefix,
  hasTaskPrefix,
  parseQuickGrade,
  parseQuickTask,
} from "@/lib/command-parser";
import { useCoursesStore } from "@/lib/store";
import { useTasksStore } from "@/lib/task-store";
import { makeCourse, makeItem } from "./fixtures";

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

// Wednesday, Oct 14, 2026 (local time).
const NOW = new Date(2026, 9, 14, 12, 0, 0);

function sampleCourses() {
  const csc384 = makeCourse({
    code: "CSC384H1",
    title: "Introduction to Artificial Intelligence",
    status: "in_progress",
    items: [
      makeItem({ name: "Quiz 1", weight: 5, score: 8, possible: 10 }),
      makeItem({ name: "Assignment 2: Search", weight: 15, score: null }),
      makeItem({ name: "Midterm Exam", weight: 20, score: null }),
    ],
  });
  const csc369 = makeCourse({
    code: "CSC369",
    title: "Operating Systems",
    status: "in_progress",
    items: [makeItem({ name: "Lab 1", weight: 10, score: null })],
  });
  const completed = makeCourse({
    code: "CSC384",
    title: "Old AI",
    status: "completed",
    finalPercent: 90,
    items: [makeItem({ name: "Quiz 1", score: 10, possible: 10 })],
  });
  const planned = makeCourse({
    code: "CSC343",
    title: "Databases",
    status: "planned",
    items: [makeItem({ name: "Schema Design", weight: 10, score: null })],
  });
  return { csc384, csc369, completed, planned, list: [completed, csc384, csc369, planned] };
}

describe("command prefixes", () => {
  it("detects task prefixes case-insensitively", () => {
    expect(hasTaskPrefix("add review slides")).toBe(true);
    expect(hasTaskPrefix("Task finish lab")).toBe(true);
    expect(hasTaskPrefix("TODO email TA")).toBe(true);
    expect(hasTaskPrefix("t read chapter 4")).toBe(true);
    expect(hasTaskPrefix("todoist")).toBe(false);
    expect(hasTaskPrefix("grade CSC384 A1 9/10")).toBe(false);
  });

  it("detects grade prefixes case-insensitively", () => {
    expect(hasGradePrefix("grade CSC384 Quiz 1 9/10")).toBe(true);
    expect(hasGradePrefix("Score CSC369 Lab 1 88%")).toBe(true);
    expect(hasGradePrefix("g CSC384 Midterm 82")).toBe(true);
    expect(hasGradePrefix("grading rubric")).toBe(false);
    expect(hasGradePrefix("add CSC384 A2")).toBe(false);
  });
});

describe("parseQuickTask", () => {
  it("parses prefix, course code, weekday due date, and priority flags", () => {
    const { csc384, list } = sampleCourses();

    expect(parseQuickTask("add CSC384 A2 due fri !high", list, NOW)).toEqual({
      title: "A2",
      courseId: csc384.id,
      courseLabel: "CSC384H1",
      dueDate: "2026-10-16",
      priority: "high",
    });

    expect(parseQuickTask("task CSC 384 finish proofs due next fri p3", list, NOW)).toEqual({
      title: "finish proofs",
      courseId: csc384.id,
      courseLabel: "CSC384H1",
      dueDate: "2026-10-23",
      priority: "low",
    });

    expect(parseQuickTask("todo CSC384H1 study notes !med", list, NOW)).toEqual({
      title: "study notes",
      courseId: csc384.id,
      courseLabel: "CSC384H1",
      dueDate: null,
      priority: "medium",
    });
  });

  it("parses today, tomorrow, ISO dates, and month/day dates", () => {
    const { list } = sampleCourses();

    expect(parseQuickTask("t submit form tod !hi", list, NOW)).toMatchObject({
      title: "submit form",
      dueDate: "2026-10-14",
      priority: "high",
    });
    expect(parseQuickTask("add buy scantron by tmrw p2", list, NOW)).toMatchObject({
      title: "buy scantron",
      dueDate: "2026-10-15",
      priority: "medium",
    });
    expect(parseQuickTask("add draft report on 2026-11-02", list, NOW)).toMatchObject({
      title: "draft report",
      dueDate: "2026-11-02",
    });
    // Oct 15 is upcoming in 2026; Oct 10 already passed so it rolls to 2027.
    expect(parseQuickTask("add review Oct 15", list, NOW)?.dueDate).toBe("2026-10-15");
    expect(parseQuickTask("add prep Oct 10", list, NOW)?.dueDate).toBe("2027-10-10");
  });

  it("prefers in_progress course when codes match and returns null for empty cleaned titles", () => {
    const { csc384, list } = sampleCourses();

    expect(parseQuickTask("add CSC384 office hours", list, NOW)?.courseId).toBe(csc384.id);
    expect(parseQuickTask("add", list, NOW)).toBeNull();
    expect(parseQuickTask("add CSC384 due tomorrow !high", list, NOW)).toBeNull();
    expect(parseQuickTask("   ", list, NOW)).toBeNull();
  });
});

describe("parseQuickGrade", () => {
  it("parses fraction, percent, and prefixed bare numbers", () => {
    const { csc384, csc369, list } = sampleCourses();

    expect(parseQuickGrade("CSC384 Quiz 1 9/10", list)).toEqual({
      courseId: csc384.id,
      courseLabel: "CSC384H1",
      itemId: csc384.items[0].id,
      itemName: "Quiz 1",
      score: 9,
      possible: 10,
      isNewItem: false,
    });

    expect(parseQuickGrade("CSC369 Lab 1 84%", list)).toEqual({
      courseId: csc369.id,
      courseLabel: "CSC369",
      itemId: csc369.items[0].id,
      itemName: "Lab 1",
      score: 84,
      possible: null,
      isNewItem: false,
    });

    expect(parseQuickGrade("grade CSC384 Midterm 88", list)).toEqual({
      courseId: csc384.id,
      courseLabel: "CSC384H1",
      itemId: csc384.items[2].id,
      itemName: "Midterm Exam",
      score: 88,
      possible: null,
      isNewItem: false,
    });

    // Bare trailing number without a grade prefix should not trigger quick grade.
    expect(parseQuickGrade("CSC384 Midterm 88", list)).toBeNull();
  });

  it("creates a new item when numeric tokens disagree and matches by title for planned courses", () => {
    const { csc384, planned, list } = sampleCourses();

    expect(parseQuickGrade("grade CSC384 Quiz 3 9/10", list)).toEqual({
      courseId: csc384.id,
      courseLabel: "CSC384H1",
      itemId: null,
      itemName: "Quiz 3",
      score: 9,
      possible: 10,
      isNewItem: true,
    });

    expect(parseQuickGrade("score Databases Schema Design 95%", list)).toEqual({
      courseId: planned.id,
      courseLabel: "CSC343",
      itemId: planned.items[0].id,
      itemName: "Schema Design",
      score: 95,
      possible: null,
      isNewItem: false,
    });
  });

  it("ignores completed courses and rejects invalid scores", () => {
    const completedOnly = [sampleCourses().completed];
    expect(parseQuickGrade("grade CSC384 Quiz 1 9/10", completedOnly)).toBeNull();

    const { list } = sampleCourses();
    expect(parseQuickGrade("grade CSC384 Quiz 1 9/0", list)).toBeNull();
    expect(parseQuickGrade("grade CSC384 Quiz 1 120%", list)).toBeNull();
    expect(parseQuickGrade("grade CSC384 9/10", list)).toBeNull();
  });
});

describe("store quick-grade support", () => {
  it("adds an imported grade item with optional score and possible atomically", () => {
    const course = makeCourse({ code: "CSC384", status: "in_progress", items: [] });
    useCoursesStore.setState({ ownerId: "user_1", loadStatus: "ready", courses: [course] });

    useCoursesStore.getState().addImportedGradeItem(course.id, {
      name: "Quiz 3",
      dueDate: null,
      score: 9,
      possible: 10,
    });

    const added = useCoursesStore.getState().courses[0].items[0];
    expect(added.name).toBe("Quiz 3");
    expect(added.score).toBe(9);
    expect(added.possible).toBe(10);
    expect(added.workStatus).toBe("graded");
  });
});

describe("CommandPalette SSR", () => {
  it("hides itself when signed out and not forced open", () => {
    useCoursesStore.setState({ ownerId: null, loadStatus: "ready", courses: [] });
    useTasksStore.setState({ tasks: [] });
    expect(renderToStaticMarkup(createElement(CommandPalette))).toBe("");
  });

  it("renders quick-task preview with course badge, due date, and priority", () => {
    const { list } = sampleCourses();
    useCoursesStore.setState({ ownerId: "user_1", loadStatus: "ready", courses: list });
    useTasksStore.setState({ tasks: [] });

    const html = text(
      renderToStaticMarkup(
        createElement(CommandPalette, {
          defaultOpen: true,
          initialQuery: "add CSC384 A2 due 2026-10-20 !high",
        }),
      ),
    );

    expect(html).toContain("COMMAND_PALETTE.EXE");
    expect(html).toContain("Quick Add Task");
    expect(html).toContain("A2");
    expect(html).toContain("CSC384H1");
    expect(html).toContain("2026-10-20");
    expect(html).toContain("HIGH");
  });

  it("renders courses and utility actions when query is empty", () => {
    const { list } = sampleCourses();
    useCoursesStore.setState({ ownerId: "user_1", loadStatus: "ready", courses: list });
    useTasksStore.setState({ tasks: [] });

    const html = text(
      renderToStaticMarkup(createElement(CommandPalette, { defaultOpen: true })),
    );

    expect(html).toContain("CSC384H1");
    expect(html).toContain("Go to Dashboard");
    expect(html).toContain("Toggle Theme");
  });

  it("renders quick-grade preview for existing updates and new items", () => {
    const { list } = sampleCourses();
    useCoursesStore.setState({ ownerId: "user_1", loadStatus: "ready", courses: list });
    useTasksStore.setState({ tasks: [] });

    const updateHtml = text(
      renderToStaticMarkup(
        createElement(CommandPalette, {
          defaultOpen: true,
          initialQuery: "grade CSC384 Quiz 1 9/10",
        }),
      ),
    );
    expect(updateHtml).toContain("Log Grade");
    expect(updateHtml).toContain("CSC384H1");
    expect(updateHtml).toContain("Quiz 1");
    expect(updateHtml).toContain("9/10");
    expect(updateHtml).toContain("Update");

    const newHtml = text(
      renderToStaticMarkup(
        createElement(CommandPalette, {
          defaultOpen: true,
          initialQuery: "grade CSC384 Quiz 3 9/10",
        }),
      ),
    );
    expect(newHtml).toContain("Log Grade");
    expect(newHtml).toContain("Quiz 3");
    expect(newHtml).toContain("New item");
  });
});
