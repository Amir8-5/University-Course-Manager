import { emptyGrading } from "@/lib/grading/course";
import type { Course, GradeItem } from "@/lib/types";

export function makeItem(fields: Partial<GradeItem> = {}): GradeItem {
  const score = fields.score ?? null;
  return {
    id: crypto.randomUUID(),
    kind: "assignment",
    name: "",
    score: null,
    weight: 0,
    categoryId: null,
    possible: null,
    dueDate: null,
    workStatus: score !== null ? "graded" : "todo",
    ...fields,
  };
}

export function makeCourse(fields: Partial<Course> = {}): Course {
  return {
    id: crypto.randomUUID(),
    title: "CSC311",
    code: "CSC311H1",
    creditHours: 0.5,
    status: "in_progress",
    term: null,
    finalPercent: null,
    passFail: false,
    grading: emptyGrading(),
    items: [],
    ...fields,
  };
}
