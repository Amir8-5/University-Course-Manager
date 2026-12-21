/**
 * Made-up courses for the landing page's live panels. Fixed ids so the server
 * and the browser render the same markup.
 */
import type { Course, GradeItem } from "./types";

function item(id: string, categoryId: string, name: string, score: number | null, kind: GradeItem["kind"]): GradeItem {
  return {
    id,
    kind,
    name,
    score,
    weight: 0,
    categoryId,
    possible: null,
    dueDate: null,
    workStatus: score !== null ? "graded" : "todo",
  };
}

export const SAMPLE_COURSE: Course = {
  id: "sample-in-progress",
  title: "Sample: Data Structures",
  code: "SMP201",
  creditHours: 0.5,
  status: "in_progress",
  term: "Fall 2026",
  finalPercent: null,
  passFail: false,
  grading: {
    categories: [
      { id: "sample-assignments", name: "Assignments", weight: 30, dropLowest: 1, expectedCount: 4 },
      { id: "sample-midterm", name: "Midterm", weight: 25 },
      { id: "sample-final", name: "Final exam", weight: 45 },
    ],
    schemes: [],
    finalCategoryId: "sample-final",
    finalExamRule: { minPercent: 40, capPercent: 47 },
    bonusPoints: 0,
  },
  items: [
    item("sample-a1", "sample-assignments", "Assignment 1", 90, "assignment"),
    item("sample-a2", "sample-assignments", "Assignment 2", 72, "assignment"),
    item("sample-a3", "sample-assignments", "Assignment 3", 85, "assignment"),
    item("sample-a4", "sample-assignments", "Assignment 4", null, "assignment"),
    item("sample-mid", "sample-midterm", "Midterm", 78, "test"),
    item("sample-exam", "sample-final", "Final exam", null, "test"),
  ],
};

function completed(id: string, code: string, title: string, finalPercent: number): Course {
  return {
    id,
    title,
    code,
    creditHours: 0.5,
    status: "completed",
    term: "Fall 2026",
    finalPercent,
    passFail: false,
    grading: { categories: [], schemes: [], finalCategoryId: null, finalExamRule: null, bonusPoints: 0 },
    items: [],
  };
}

export const SAMPLE_COURSES: Course[] = [
  completed("sample-done-1", "SMP101", "Sample: Intro to Programming", 88),
  completed("sample-done-2", "SMP150", "Sample: Calculus", 76),
  SAMPLE_COURSE,
];
