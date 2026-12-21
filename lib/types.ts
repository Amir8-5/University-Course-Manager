import type { Category, FinalExamRule, GradingScheme } from "./grading/types";

export type GradeItemKind = "assignment" | "test" | "other";

export type CourseStatus = "completed" | "in_progress" | "planned";

export type GradeItem = {
  id: string;
  kind: GradeItemKind;
  name: string;
  /** Points earned, or a percentage when `possible` is null. Null until graded. */
  score: number | null;
  /** Share of the course grade (0–100). Only used when the item has no category. */
  weight: number;
  /** Category the item counts toward; null means it's weighted on its own. */
  categoryId: string | null;
  /** Points possible; null means out of 100. */
  possible: number | null;
  /** Due date as YYYY-MM-DD. */
  dueDate: string | null;
};

/** How a course is graded, beyond its individual items. */
export type CourseGrading = {
  categories: Category[];
  /** Alternative weightings; the best one counts. */
  schemes: GradingScheme[];
  /** Category, or uncategorized item, that holds the final exam. */
  finalCategoryId: string | null;
  finalExamRule: FinalExamRule | null;
  /** Percentage points added to the course grade. */
  bonusPoints: number;
};

export type Course = {
  id: string;
  title: string;
  code: string;
  creditHours: number;
  status: CourseStatus;
  /** Term label, e.g. "Fall 2026". */
  term: string | null;
  /** Final percentage (0–100) when status is completed; null for in progress or planned */
  finalPercent: number | null;
  /** Credit/no-credit courses are left out of the GPA. */
  passFail: boolean;
  grading: CourseGrading;
  items: GradeItem[];
};
