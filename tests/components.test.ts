/** Server-renders the grading components to check what they show, without a browser. */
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

vi.mock("@/app/actions/calendar", () => ({
  getOrCreateCalendarTokenAction: vi.fn(async () => "a".repeat(48)),
  rotateCalendarTokenAction: vi.fn(async () => "b".repeat(48)),
  fetchRemoteIcsAction: vi.fn(async () => ({ text: "" })),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}));

vi.mock("@clerk/nextjs", () => ({
  SignInButton: ({ children }: { children?: unknown }) => children ?? null,
}));

vi.mock("@/lib/gpa-store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/gpa-store")>();
  const hook = <T,>(selector?: (s: ReturnType<typeof actual.useGpaScaleStore.getState>) => T) => {
    const state = actual.useGpaScaleStore.getState();
    return selector ? selector(state) : state;
  };
  return { ...actual, useGpaScaleStore: Object.assign(hook, actual.useGpaScaleStore) };
});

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

import { ActionHub } from "@/components/ActionHub";
import { CalendarSyncDialog } from "@/components/CalendarSyncDialog";
import { CategorySection } from "@/components/CategorySection";
import { CourseCard } from "@/components/CourseCard";
import { CourseDetail } from "@/components/CourseDetail";
import { Dashboard } from "@/components/Dashboard";
import { GpaChart } from "@/components/GpaChart";
import { GpaScaleManager } from "@/components/GpaScaleManager";
import { GradeItemRow } from "@/components/GradeItemRow";
import { GradingSettings } from "@/components/GradingSettings";
import { SyllabusImportPreview } from "@/components/SyllabusImportPreview";
import { toCourseImport } from "@/lib/syllabus/to-course";
import { WhatDoINeed } from "@/components/WhatDoINeed";
import { DEFAULT_100_SCALE, DEFAULT_4_SCALE, GPA_SCALE_PRESETS } from "@/lib/gpa-scales";
import { useGpaScaleStore } from "@/lib/gpa-store";
import { useCoursesStore } from "@/lib/store";
import { useTasksStore } from "@/lib/task-store";
import { toIsoDate } from "@/lib/action-hub";
import { gradeCourseModel, schemeAheadModel } from "@/lib/grading/course";
import { makeCourse, makeItem } from "./fixtures";

function mockGpaState(patch: Partial<ReturnType<typeof useGpaScaleStore.getState>>) {
  useGpaScaleStore.setState(patch);
}

function mockCoursesState(patch: Partial<ReturnType<typeof useCoursesStore.getState>>) {
  useCoursesStore.setState(patch);
}

function mockTasksState(patch: Partial<ReturnType<typeof useTasksStore.getState>>) {
  useTasksStore.setState(patch);
}

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("CategorySection", () => {
  it("shows points, the dropped score and the category summary", () => {
    const quizzes = { id: crypto.randomUUID(), name: "Quizzes", weight: 10, dropLowest: 1 };
    const items = [
      makeItem({ name: "Quiz 1", score: 14.5, possible: 16, categoryId: quizzes.id, dueDate: "2026-09-18" }),
      makeItem({ name: "Quiz 2", score: 40, categoryId: quizzes.id }),
      makeItem({ name: "Quiz 3", score: 95, categoryId: quizzes.id }),
    ];
    const course = makeCourse({ grading: { ...makeCourse().grading, categories: [quizzes] }, items });
    const result = gradeCourseModel(course).scheme.categories.find((c) => c.categoryId === quizzes.id);

    const html = text(
      renderToStaticMarkup(createElement(CategorySection, { courseId: course.id, category: quizzes, items, result })),
    );

    expect(html).toContain("14.5 / 16 (90.6%)");
    expect(html).toContain("40.00% Dropped");
    expect(html).toContain("Average 92.81% · 2 of 2 counted · 1 dropped");
    expect(html).not.toContain("Weight (%) Type"); // categorized rows have no per-item weight
  });
});

describe("GradeItemRow", () => {
  it("shows type and weight only for items weighted on their own", () => {
    const item = makeItem({ kind: "test", name: "Final exam", score: 72, weight: 40, dueDate: "2026-12-15" });
    const render = (standalone: boolean) =>
      text(
        renderToStaticMarkup(
          createElement("table", null, createElement("tbody", null, createElement(GradeItemRow, { courseId: "c", item, standalone }))),
        ),
      );

    expect(render(true)).toMatch(/Test Final exam 72\.00% 40\.00% Dec 15/);
    expect(render(false)).toMatch(/Final exam 72\.00% Dec 15/);
    expect(render(false)).not.toContain("40.00%");
  });

  it("shows clickable status pills for ungraded items and Graded when scored", () => {
    const renderRaw = (item: ReturnType<typeof makeItem>) =>
      renderToStaticMarkup(
        createElement("table", null, createElement("tbody", null, createElement(GradeItemRow, { courseId: "c", item, standalone: false }))),
      );

    const todoHtml = renderRaw(makeItem({ name: "Essay", score: null, workStatus: "todo" }));
    expect(text(todoHtml)).toContain("To Do");
    expect(todoHtml).toContain("Click to cycle status");

    const inProgHtml = renderRaw(makeItem({ name: "Lab 2", score: null, workStatus: "in_progress" }));
    expect(text(inProgHtml)).toContain("In Prog");

    const submittedHtml = renderRaw(makeItem({ name: "Proposal", score: null, workStatus: "submitted" }));
    expect(text(submittedHtml)).toContain("Submitted");

    const gradedHtml = renderRaw(makeItem({ name: "Midterm", score: 88, workStatus: "graded" }));
    expect(text(gradedHtml)).toContain("Graded");
    expect(gradedHtml).not.toContain("Click to cycle status");
  });
});

describe("What do I need? and grading rules", () => {
  /** CSC384 from the Fall 2026 workbook, entered the way the app stores it. */
  function csc384() {
    const assignments = { id: crypto.randomUUID(), name: "Assignments", weight: 40 };
    const tests = { id: crypto.randomUUID(), name: "Term tests", weight: 20 };
    const surveys = { id: crypto.randomUUID(), name: "Surveys", weight: 1 };
    const final = makeItem({ kind: "test", name: "Final exam", weight: 39 });
    return makeCourse({
      grading: {
        categories: [assignments, tests, surveys],
        schemes: [],
        finalCategoryId: final.id,
        finalExamRule: { minPercent: 40, capPercent: 47 },
        bonusPoints: 0,
      },
      items: [
        ...[99, 100, 100, 100].map((score) => makeItem({ score, categoryId: assignments.id })),
        ...[86, 71].map((score) => makeItem({ score, categoryId: tests.id })),
        ...Array.from({ length: 5 }, () => makeItem({ score: 1, possible: 1, categoryId: surveys.id })),
        final,
      ],
    });
  }

  it("lists what each letter needs, including the jump at the final's minimum", () => {
    const course = csc384();
    const html = text(renderToStaticMarkup(createElement(WhatDoINeed, { course })));

    expect(html).toContain("Highest grade still possible: 95.60%");
    expect(html).toMatch(/A\+ 90% 85\.64% 85\.64%/);
    expect(html).toMatch(/B- 70% 40\.00% 40\.00%/); // not 34.36%: below 40% the grade is capped at 47%
    expect(html).toMatch(/D- 50% 40\.00%/);
  });

  it("doesn't call every grade out of reach on the final before anything is graded", () => {
    const fresh = csc384();
    const course = { ...fresh, items: fresh.items.map((i) => ({ ...i, score: null })) };
    const html = text(renderToStaticMarkup(createElement(WhatDoINeed, { course })));

    expect(html).not.toContain("Out of reach");
    // No current grade to keep on the rest, so no final column yet.
    expect(html).not.toContain("On the final");
    expect(html).toMatch(/A\+ 90% 90\.00%/);
    expect(html).toMatch(/D- 50% 50\.00%/);
  });

  it("keeps the listed weights until the final is graded, and says which weighting is ahead", () => {
    const course = csc384();
    const final = course.items.at(-1)!;
    const withScheme = {
      ...course,
      grading: {
        ...course.grading,
        schemes: [{ id: crypto.randomUUID(), name: "Heavier final", weights: { [final.id]: 59, [course.grading.categories[1].id]: 0 } }],
      },
    };
    const result = gradeCourseModel(withScheme);

    // Not 100%: under Heavier final only the assignments and surveys are graded so far.
    expect(result.scheme.name).toBe("Weights as listed");
    expect(result.grade).toBeCloseTo(92.78688525, 8);
    // 92.79% on the final under Heavier final: 39.9 + 1 + 59 × 92.79%.
    expect(schemeAheadModel(withScheme)).toEqual({
      name: "Heavier final",
      grade: expect.closeTo(95.6442623, 6),
      inUseGrade: expect.closeTo(92.78688525, 6),
    });
    const html = text(renderToStaticMarkup(createElement(GradingSettings, { course: withScheme, result })));
    expect(html).toContain("In use now: Weights as listed");
  });

  it("uses the best of the listed weights and each alternative weighting", () => {
    const course = csc384();
    const final = course.items.at(-1)!;
    const graded = {
      ...course,
      items: course.items.map((i) => (i.id === final.id ? { ...i, score: 95 } : i)),
      grading: {
        ...course.grading,
        schemes: [{ id: crypto.randomUUID(), name: "Heavier final", weights: { [final.id]: 59, [course.grading.categories[1].id]: 0 } }],
      },
    };
    // Term tests (78.5%) moved onto a 95% final: 96.95% vs 93.65% with the listed weights.
    const result = gradeCourseModel(graded);

    expect(result.scheme.name).toBe("Heavier final");
    expect(result.grade).toBeCloseTo(96.95, 8);
    const html = text(renderToStaticMarkup(createElement(GradingSettings, { course: graded, result })));
    expect(html).toContain("In use now: Heavier final");
  });
});

describe("SyllabusImportPreview", () => {
  it("shows categories, the final-exam rule, weightings, warnings and notes", () => {
    const group = { kind: "assignment" as const, dropLowest: 0, weightsByRank: null, items: [] };
    const preview = toCourseImport({
      components: [
        { ...group, name: "Weekly preparation", weight: 6, count: 11, dropLowest: 3 },
        { ...group, name: "Term tests", kind: "test", weight: 30, count: 2, weightsByRank: [20, 10] },
        { ...group, name: "Labs", weight: 10, count: null, dropLowest: 1 },
        { ...group, name: "Final exam", kind: "test", weight: 41.5, count: 1, items: [{ name: "Final exam", dueDate: "2026-12-15" }] },
      ],
      finalExam: { component: "Final exam", minimumPercent: 40, belowMinimum: "cap", capPercent: 47 },
      alternativeWeightings: [{ name: "Heavier final", weights: [{ component: "Final exam", weight: 51.5 }, { component: "Term tests", weight: 20 }] }],
      notes: ["A missed test's weight moves to the final."],
    });

    const html = text(renderToStaticMarkup(createElement(SyllabusImportPreview, { preview, truncated: true })));

    expect(html).toContain("only the parts about grading were read");
    expect(html).toContain("Weekly preparation Assignment 6% best 8 of 11 count");
    expect(html).toContain("Term tests Test 30% 2 items · by rank: 20%, 10%");
    expect(html).toContain("Labs — 10% number of items not given · lowest 1 dropped");
    expect(html).toContain("how many there are, so add them as they come"); // warning for Labs
    expect(html).toContain("Final exam Test 41.5% due 2026-12-15");
    expect(html).toContain("Total 87.5%");
    expect(html).toContain("Weights add up to 87.5%, not 100%."); // a warning to check
    expect(html).toContain("Final-exam rule: below 40% on Final exam, the course grade is capped at 47%.");
    expect(html).toContain("Heavier final: Final exam 51.5%, Term tests 20%");
    expect(html).toContain("weight moves to the final.");
  });
});

describe("CourseCard", () => {
  it("shows term badge and neutral planned display", () => {
    const planned = makeCourse({
      title: "Operating Systems",
      code: "CSC369",
      term: "Winter 2027",
      status: "planned",
      creditHours: 3,
    });
    const html = text(renderToStaticMarkup(createElement(CourseCard, { course: planned })));

    expect(html).toContain("CSC369");
    expect(html).toContain("Winter 2027");
    expect(html).toContain("3 CR");
    expect(html).toContain("Planned");
    expect(html).not.toContain("Average");
  });
});

describe("GpaChart", () => {
  it("renders raw percentages when using the 100% scale", () => {
    const c1 = makeCourse({ title: "Math", status: "completed", finalPercent: 80, creditHours: 3 });
    const c2 = makeCourse({ title: "Physics", status: "completed", finalPercent: 90, creditHours: 3 });
    const html = text(
      renderToStaticMarkup(
        createElement(GpaChart, {
          courses: [c1, c2],
          gpa: 85,
          maxGpa: 100,
          grades: DEFAULT_100_SCALE,
          scaleType: "100",
        }),
      ),
    );

    expect(html).toContain("85.0%");
    expect(html).toContain("AVG / 100%");
    expect(html).toContain("+40.0%");
    expect(html).toContain("+45.0%");
  });
});

describe("GpaScaleManager", () => {
  it("renders all 7 presets, editable GPA points, and prior academic record", () => {
    mockGpaState({
      scaleType: "4.0-us",
      grades: DEFAULT_4_SCALE,
      priorRecord: { credits: 12, gpa: 3.5 },
    });
    const rawHtml = renderToStaticMarkup(createElement(GpaScaleManager, { defaultOpen: true }));
    const html = text(rawHtml);

    expect(html).toContain("Scale: 4.0 US");
    for (const preset of GPA_SCALE_PRESETS) {
      expect(html).toContain(preset.shortLabel);
    }
    expect(html).toContain("Prior Academic Record");
    expect(html).toContain("Prior Credits");
    expect(html).toContain("Prior GPA");
    expect(rawHtml).toContain('aria-label="GPA points for A+"');
  });

  it("shows percentage note on the 100% scale", () => {
    mockGpaState({ scaleType: "100", grades: DEFAULT_100_SCALE, priorRecord: null });
    const rawHtml = renderToStaticMarkup(createElement(GpaScaleManager, { defaultOpen: true }));
    const html = text(rawHtml);

    expect(html).toContain("Scale: 100%");
    expect(html).toContain("The 100% scale averages raw percentages directly");
    expect(rawHtml).not.toContain('aria-label="GPA points for A+"');
  });
});

describe("Dashboard", () => {
  it("renders term filter strip, planned section, and cumulative prior GPA card", () => {
    mockGpaState({
      scaleType: "4.0",
      grades: DEFAULT_4_SCALE,
      priorRecord: { credits: 10, gpa: 3.0 },
    });
    mockCoursesState({
      loadStatus: "ready",
      courses: [
        makeCourse({
          title: "AI",
          code: "CSC384",
          status: "completed",
          finalPercent: 90,
          creditHours: 1,
          term: "Fall 2026",
        }),
        makeCourse({
          title: "Compilers",
          code: "CSC488",
          status: "planned",
          creditHours: 0.5,
          term: "Winter 2027",
        }),
        makeCourse({
          title: "Misc Elective",
          status: "in_progress",
          creditHours: 0.5,
          term: null,
        }),
      ],
    });

    const html = text(renderToStaticMarkup(createElement(Dashboard)));

    expect(html).toContain("All Terms");
    expect(html).toContain("ACTION_HUB.EXE");
    expect(html).toContain("Winter 2027");
    expect(html).toContain("Fall 2026");
    expect(html).toContain("Unassigned");
    expect(html).toContain("By Status");
    expect(html).toContain("By Term");
    expect(html).toContain("Planned");
    expect(html).toContain("1 planned");
    expect(html).toContain("Cumulative GPA");
    expect(html).toContain("Includes 10 prior cr");
  });
});

describe("CourseDetail", () => {
  it("shows planned banner, start course button, term picker, and credit hours input", () => {
    const planned = makeCourse({
      title: "Databases",
      code: "CSC343",
      status: "planned",
      creditHours: 3,
      term: "Winter 2027",
    });
    mockCoursesState({ loadStatus: "ready", courses: [planned] });
    mockGpaState({ scaleType: "4.0", grades: DEFAULT_4_SCALE, priorRecord: null });

    const rawHtml = renderToStaticMarkup(createElement(CourseDetail, { courseId: planned.id }));
    const html = text(rawHtml);

    expect(html).toContain("Planned course — excluded from GPA until started");
    expect(html).toContain("Start course");
    expect(rawHtml).toContain('aria-label="Course term season"');
    expect(rawHtml).toContain('aria-label="Course term year"');
    expect(rawHtml).toContain('aria-label="Quick credit presets"');
    expect(html).toContain("Add category");
    expect(html).toContain("Add single item");
  });
});

describe("ActionHub", () => {
  function seedHub() {
    const today = toIsoDate();
    const yesterdayDate = new Date();
    yesterdayDate.setDate(yesterdayDate.getDate() - 1);
    const yesterday = toIsoDate(yesterdayDate);

    const course = makeCourse({
      title: "Operating Systems",
      code: "CSC369",
      status: "in_progress",
      items: [
        makeItem({ name: "A1 Virtual Mem", weight: 15, dueDate: yesterday, workStatus: "todo" }),
        makeItem({ name: "Quiz 1", weight: 5, dueDate: today, workStatus: "in_progress" }),
        makeItem({ name: "Survey", weight: 1, dueDate: today, score: 100, workStatus: "graded" }),
      ],
    });
    mockCoursesState({ loadStatus: "ready", courses: [course] });
    mockTasksState({
      tasks: [
        {
          id: crypto.randomUUID(),
          courseId: course.id,
          title: "Read Chapter 7",
          dueDate: today,
          status: "todo",
          priority: "high",
          notes: "",
        },
        {
          id: crypto.randomUUID(),
          courseId: null,
          title: "Email TA",
          dueDate: null,
          status: "done",
          priority: "low",
          notes: "",
        },
      ],
    });
    return { today };
  }

  it("renders upcoming list view with buckets, weights, priorities, status bar, and toolbarExtra", () => {
    seedHub();
    const rawHtml = renderToStaticMarkup(
      createElement(ActionHub, {
        defaultView: "list",
        toolbarExtra: createElement("button", { type: "button" }, "Sync Calendar"),
      }),
    );
    const html = text(rawHtml);

    expect(html).toContain("ACTION_HUB.EXE — DEADLINES &amp; TASKS");
    expect(html).toContain("Overdue");
    expect(html).toContain("A1 Virtual Mem");
    expect(html).toContain("15%");
    expect(html).toContain("Today");
    expect(html).toContain("Read Chapter 7");
    expect(html).toContain("HIGH");
    expect(html).not.toContain("Email TA"); // done hidden by default
    expect(html).toContain("Sync Calendar");
    expect(html).toContain("OPEN: 3");
    expect(html).toContain("OVERDUE: 1");
    expect(html).toContain("THIS WEEK: 2");
  });

  it("renders kanban board view with all 3 columns and move controls", () => {
    seedHub();
    const rawHtml = renderToStaticMarkup(createElement(ActionHub, { defaultView: "board" }));
    const html = text(rawHtml);

    expect(html).toContain("To Do");
    expect(html).toContain("In Progress");
    expect(html).toContain("Done / Submitted");
    expect(html).toContain("A1 Virtual Mem");
    expect(html).toContain("Quiz 1");
    expect(html).toContain("Email TA");
    expect(rawHtml).toContain('aria-label="Move A1 Virtual Mem to In Progress"');
    expect(rawHtml).toContain('aria-label="Move Quiz 1 to To Do"');
  });

  it("renders calendar view with weekday headers, day items, and quick-add prefill", () => {
    const { today } = seedHub();
    const rawHtml = renderToStaticMarkup(createElement(ActionHub, { defaultView: "calendar" }));
    const html = text(rawHtml);

    expect(html).toContain("Sun");
    expect(html).toContain("Sat");
    expect(html).toContain(`Due on ${today}`);
    expect(html).toContain("Quiz 1");
    expect(html).toContain("Read Chapter 7");
    expect(html).toContain("Prefill date in quick-add");
  });
});

describe("CalendarSyncDialog", () => {
  it("renders export tab for guests with download button and sign-in note for live feed", () => {
    mockCoursesState({ loadStatus: "ready", storage: "browser", courses: [] });
    mockTasksState({ tasks: [] });

    const html = text(
      renderToStaticMarkup(createElement(CalendarSyncDialog, { defaultOpen: true, defaultTab: "export" })),
    );

    expect(html).toContain("Calendar Sync");
    expect(html).toContain("CALENDAR_SYNC.EXE");
    expect(html).toContain("Download all deadlines (.ics)");
    expect(html).toContain("Sign in to unlock a live auto-updating calendar subscription link");
  });

  it("renders live subscription controls for signed-in accounts and import tab inputs", () => {
    mockCoursesState({ loadStatus: "ready", storage: "account", courses: [] });
    mockTasksState({ tasks: [] });

    const exportHtml = text(
      renderToStaticMarkup(createElement(CalendarSyncDialog, { defaultOpen: true, defaultTab: "export" })),
    );
    expect(exportHtml).toContain("Copy link");
    expect(exportHtml).toContain("Regenerate link");

    const importRaw = renderToStaticMarkup(
      createElement(CalendarSyncDialog, { defaultOpen: true, defaultTab: "import" }),
    );
    const importHtml = text(importRaw);
    expect(importHtml).toContain("Upload .ics File");
    expect(importHtml).toContain("Fetch from LMS Calendar URL");
    expect(importRaw).toContain('accept=".ics,text/calendar"');
    expect(importRaw).toContain('aria-label="LMS calendar URL"');
  });
});
