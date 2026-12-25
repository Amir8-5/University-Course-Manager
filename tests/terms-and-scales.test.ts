import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeCourse, makeItem } from "./fixtures";

vi.mock("@/app/actions/db", () => ({
  saveCourseAction: vi.fn(async () => {}),
  deleteCourseAction: vi.fn(async () => {}),
  saveGpaScaleAction: vi.fn(async () => {}),
  saveTaskAction: vi.fn(async () => {}),
  deleteTaskAction: vi.fn(async () => {}),
}));

import {
  GPA_SCALE_PRESETS,
  MAX_GPA,
  defaultsForScaleType,
  isPercentageScale,
  maxGpaForScale,
  type GpaScaleType,
} from "@/lib/gpa-scales";
import { academicSummary, getCourseGradePercent, gpaFromCourses } from "@/lib/grades";
import { useGpaScaleStore } from "@/lib/gpa-store";
import { flushPendingSaves, useCoursesStore } from "@/lib/store";
import {
  compareTermsAsc,
  compareTermsDesc,
  currentDefaultTerm,
  formatTerm,
  parseTerm,
  uniqueTerms,
} from "@/lib/terms";

describe("lib/terms", () => {
  it("formats and parses terms case-insensitively", () => {
    expect(formatTerm("Fall", 2026)).toBe("Fall 2026");
    expect(parseTerm("  winter   2027 ")).toEqual({ season: "Winter", year: 2027 });
    expect(parseTerm("Spring 2025")).toEqual({ season: "Spring", year: 2025 });
    expect(parseTerm("Summer 2026")).toEqual({ season: "Summer", year: 2026 });
    expect(parseTerm("Not a term")).toBeNull();
    expect(parseTerm(null)).toBeNull();
    expect(parseTerm(undefined)).toBeNull();
  });

  it("sorts structured terms chronologically, unknown strings after, and null last", () => {
    const terms: Array<string | null> = [
      null,
      "Winter 2026",
      "Custom B",
      "Fall 2026",
      "Summer 2026",
      "Custom A",
      "Spring 2026",
      "Fall 2025",
    ];
    expect([...terms].sort(compareTermsDesc)).toEqual([
      "Fall 2026",
      "Summer 2026",
      "Spring 2026",
      "Winter 2026",
      "Fall 2025",
      "Custom A",
      "Custom B",
      null,
    ]);
    expect([...terms].sort(compareTermsAsc)).toEqual([
      "Fall 2025",
      "Winter 2026",
      "Spring 2026",
      "Summer 2026",
      "Fall 2026",
      "Custom A",
      "Custom B",
      null,
    ]);
  });

  it("computes the default term from calendar month", () => {
    expect(currentDefaultTerm(new Date(2026, 0, 15))).toBe("Winter 2026");
    expect(currentDefaultTerm(new Date(2026, 3, 30))).toBe("Winter 2026");
    expect(currentDefaultTerm(new Date(2026, 4, 1))).toBe("Spring 2026");
    expect(currentDefaultTerm(new Date(2026, 5, 15))).toBe("Spring 2026");
    expect(currentDefaultTerm(new Date(2026, 6, 1))).toBe("Summer 2026");
    expect(currentDefaultTerm(new Date(2026, 7, 31))).toBe("Summer 2026");
    expect(currentDefaultTerm(new Date(2026, 8, 1))).toBe("Fall 2026");
    expect(currentDefaultTerm(new Date(2026, 11, 20))).toBe("Fall 2026");
  });

  it("returns unique non-null terms sorted newest first", () => {
    expect(
      uniqueTerms([
        { term: "Winter 2026" },
        { term: null },
        { term: "Fall 2026" },
        { term: "Winter 2026" },
        { term: "Summer 2025" },
      ]),
    ).toEqual(["Fall 2026", "Winter 2026", "Summer 2025"]);
  });
});

describe("GPA scale presets", () => {
  const expectedIds: GpaScaleType[] = ["4.0", "4.0-us", "4.3", "9.0", "10.0", "12.0", "100"];

  it("exposes all 7 presets with valid descending thresholds and cloned defaults", () => {
    expect(GPA_SCALE_PRESETS.map((p) => p.id)).toEqual(expectedIds);
    for (const id of expectedIds) {
      const rows = defaultsForScaleType(id);
      expect(rows.length).toBeGreaterThanOrEqual(11);
      expect(rows.at(-1)).toMatchObject({ letter: "F", minPercent: 0, gpaPoints: 0 });
      for (let i = 1; i < rows.length; i++) {
        expect(rows[i - 1].minPercent).toBeGreaterThan(rows[i].minPercent);
      }
      rows[0].minPercent = 99;
      expect(defaultsForScaleType(id)[0].minPercent).not.toBe(99);
    }
  });

  it("computes maxGpaForScale and isPercentageScale correctly", () => {
    expect(isPercentageScale("100")).toBe(true);
    expect(isPercentageScale("4.0")).toBe(false);
    expect(maxGpaForScale("100", defaultsForScaleType("100"))).toBe(100);
    expect(maxGpaForScale("4.0", defaultsForScaleType("4.0"))).toBe(4.0);
    expect(maxGpaForScale("12.0", defaultsForScaleType("12.0"))).toBe(12.0);
    expect(MAX_GPA["4.3"]).toBe(4.3);
    const custom = [{ letter: "A+", minPercent: 90, gpaPoints: 5.0 }, { letter: "F", minPercent: 0, gpaPoints: 0 }];
    expect(maxGpaForScale("4.0", custom)).toBe(5.0);
  });

  it("keeps priorRecord when changing scaleType or resetting defaults", () => {
    useGpaScaleStore.getState().setPriorRecord({ credits: 10, gpa: 3.6 });
    useGpaScaleStore.getState().setScaleType("12.0");
    expect(useGpaScaleStore.getState().priorRecord).toEqual({ credits: 10, gpa: 3.6 });
    useGpaScaleStore.getState().updateGradeRow(0, { minPercent: 95, gpaPoints: 13 });
    expect(useGpaScaleStore.getState().grades[0]).toMatchObject({ minPercent: 95, gpaPoints: 13 });
    useGpaScaleStore.getState().resetToDefaults();
    expect(useGpaScaleStore.getState().grades[0]).toMatchObject({ minPercent: 90, gpaPoints: 12 });
    expect(useGpaScaleStore.getState().priorRecord).toEqual({ credits: 10, gpa: 3.6 });
  });
});

describe("academicSummary, planned courses, and percentage scale", () => {
  it("excludes planned courses from GPA and getCourseGradePercent even if they have items", () => {
    const planned = makeCourse({
      status: "planned",
      term: "Winter 2027",
      finalPercent: 95,
      items: [makeItem({ name: "Draft test", score: 90, weight: 50 })],
    });
    const completed = makeCourse({
      status: "completed",
      creditHours: 1,
      finalPercent: 80, // 3.7 on 4.0 scale
    });

    expect(getCourseGradePercent(planned)).toBeNull();
    expect(gpaFromCourses([planned, completed], defaultsForScaleType("4.0"))).toBeCloseTo(3.7);
    const summary = academicSummary([planned, completed], defaultsForScaleType("4.0"));
    expect(summary.credits).toBe(1);
    expect(summary.cumulativeCredits).toBe(1);
  });

  it("combines priorRecord for standard GPA scales", () => {
    const courses = [
      makeCourse({ status: "completed", creditHours: 0.5, finalPercent: 90 }), // 4.0
      makeCourse({ status: "completed", creditHours: 0.5, finalPercent: 77 }), // 3.3
    ];
    const summary = academicSummary(courses, defaultsForScaleType("4.0"), {
      prior: { credits: 1.0, gpa: 3.0 },
      scaleType: "4.0",
    });
    expect(summary.credits).toBeCloseTo(1.0);
    expect(summary.gpa).toBeCloseTo(3.65);
    expect(summary.cumulativeCredits).toBeCloseTo(2.0);
    expect(summary.cumulativeGpa).toBeCloseTo((3.0 * 1.0 + 3.65 * 1.0) / 2.0);
  });

  it("uses weighted average percentage and priorRecord on the 100% scale", () => {
    const courses = [
      makeCourse({ status: "completed", creditHours: 0.5, finalPercent: 80 }),
      makeCourse({ status: "completed", creditHours: 0.5, finalPercent: 90 }),
    ];
    expect(gpaFromCourses(courses, defaultsForScaleType("100"), "100")).toBeCloseTo(85);
    const summary = academicSummary(courses, defaultsForScaleType("100"), {
      prior: { credits: 1.0, gpa: 75 },
      scaleType: "100",
    });
    expect(summary.gpa).toBeCloseTo(85);
    expect(summary.averagePercent).toBeCloseTo(85);
    expect(summary.cumulativeCredits).toBeCloseTo(2.0);
    expect(summary.cumulativeGpa).toBeCloseTo(80);
  });
});

describe("planned editing and completeTerm in store", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useCoursesStore.setState({ courses: [], ownerId: "user_1", loadStatus: "ready", saveStatus: "idle" });
  });

  afterEach(async () => {
    await flushPendingSaves();
    vi.useRealTimers();
  });

  it("allows editing items on planned courses and clears finalPercent when switching to planned", () => {
    const c = makeCourse({ status: "planned", term: "Winter 2027", finalPercent: null });
    useCoursesStore.setState({ courses: [c] });

    useCoursesStore.getState().addGradeItem(c.id, "assignment");
    const itemId = useCoursesStore.getState().courses[0].items[0].id;
    useCoursesStore.getState().updateGradeItem(c.id, itemId, { name: "A1", weight: 20, score: 85 });
    expect(useCoursesStore.getState().courses[0].items).toHaveLength(1);

    useCoursesStore.getState().updateCourseMeta(c.id, { status: "completed" });
    expect(useCoursesStore.getState().courses[0].finalPercent).toBe(85);

    useCoursesStore.getState().updateCourseMeta(c.id, { status: "planned" });
    expect(useCoursesStore.getState().courses[0].finalPercent).toBeNull();

    useCoursesStore.getState().removeGradeItem(c.id, itemId);
    expect(useCoursesStore.getState().courses[0].items).toHaveLength(0);
  });

  it("completeTerm marks only in-progress courses in that term as completed and prefills finalPercent", () => {
    const fallActive1 = makeCourse({
      status: "in_progress",
      term: "Fall 2026",
      items: [makeItem({ name: "Midterm", score: 82, weight: 40 })],
    });
    const fallActive2 = makeCourse({ status: "in_progress", term: "Fall 2026", items: [] });
    const fallPlanned = makeCourse({ status: "planned", term: "Fall 2026" });
    const winterActive = makeCourse({ status: "in_progress", term: "Winter 2027" });
    useCoursesStore.setState({ courses: [fallActive1, fallActive2, fallPlanned, winterActive] });

    const count = useCoursesStore.getState().completeTerm("Fall 2026");
    expect(count).toBe(2);

    const byId = new Map(useCoursesStore.getState().courses.map((c) => [c.id, c]));
    expect(byId.get(fallActive1.id)).toMatchObject({ status: "completed", finalPercent: 82 });
    expect(byId.get(fallActive2.id)).toMatchObject({ status: "completed", finalPercent: null });
    expect(byId.get(fallPlanned.id)?.status).toBe("planned");
    expect(byId.get(winterActive.id)?.status).toBe("in_progress");

    expect(useCoursesStore.getState().completeTerm("Fall 2026")).toBe(0);
  });
});
