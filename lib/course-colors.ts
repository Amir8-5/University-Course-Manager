import type { Course } from "./types";

/** Distinct colors for in-progress courses. */
export const COLORS = [
  "#6d28d9",
  "#2563eb",
  "#059669",
  "#d97706",
  "#dc2626",
  "#db2777",
  "#0891b2",
  "#4f46e5",
];

/** Single color for every completed course. */
export const COMPLETED_COLOR = "#9ca3af";

/**
 * One color per course, shared by the dashboard cards and the GPA chart so they always match.
 * In-progress courses cycle through COLORS in list order, whether or not they have grades yet.
 */
export function courseColors(courses: Course[]): Map<string, string> {
  const map = new Map<string, string>();
  let i = 0;
  for (const c of courses) {
    map.set(c.id, c.status === "completed" ? COMPLETED_COLOR : COLORS[i++ % COLORS.length]);
  }
  return map;
}
