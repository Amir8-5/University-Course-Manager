import { courseColors } from "./course-colors";
import { defaultCategoryWeight } from "./grading/engine";
import type { Course, GradeItem, StudentTask, TaskPriority, TaskStatus, WorkStatus } from "./types";

export type ActionBoardColumn = "todo" | "in_progress" | "done";

export type DueBucket = "overdue" | "today" | "this_week" | "later" | "no_date";

export type ActionItem = {
  key: string;
  source: "grade_item" | "task";
  title: string;
  courseId: string | null;
  courseCode: string | null;
  courseTitle: string | null;
  courseColor: string | null;
  dueDate: string | null;
  weightPercent: number | null;
  boardColumn: ActionBoardColumn;
  workStatus?: WorkStatus;
  taskStatus?: TaskStatus;
  priority?: TaskPriority;
  score?: number | null;
  possible?: number | null;
  itemId?: string;
  taskId?: string;
  notes?: string;
};

const MS_PER_DAY = 86_400_000;

const PRIORITY_RANK: Record<TaskPriority, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

/** Local calendar date as YYYY-MM-DD. */
export function toIsoDate(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function daysBetween(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split("-").map(Number);
  const [ty, tm, td] = toIso.split("-").map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / MS_PER_DAY);
}

/** Share of the course grade (0–100) one item is worth if it counts: a category's weight, split over the items kept. */
export function effectiveItemWeight(course: Course, item: GradeItem): number {
  if (item.categoryId === null) return item.weight;
  const category = course.grading.categories.find((c) => c.id === item.categoryId);
  if (!category) return item.weight;
  const listed = course.items.filter((i) => i.categoryId === category.id).length;
  const count = Math.max(listed, category.expectedCount ?? 0, 1);
  // Items weighted by rank don't have a fixed worth, so use the average rank.
  const kept = category.rankWeights?.length
    ? Math.min(count, category.rankWeights.length)
    : count - (category.dropLowest ?? 0);
  return defaultCategoryWeight(category) / Math.max(kept, 1);
}

function workStatusToColumn(status: WorkStatus): ActionBoardColumn {
  if (status === "todo") return "todo";
  if (status === "in_progress") return "in_progress";
  return "done";
}

/** Combines active courses' grade items and all student tasks into one list. */
export function buildActionItems(courses: Course[], tasks: StudentTask[]): ActionItem[] {
  const colors = courseColors(courses);
  const courseById = new Map(courses.map((c) => [c.id, c]));
  const items: ActionItem[] = [];

  for (const course of courses) {
    if (course.status !== "in_progress") continue;
    const courseColor = colors.get(course.id) ?? null;
    for (const item of course.items) {
      items.push({
        key: `grade:${course.id}:${item.id}`,
        source: "grade_item",
        title: item.name.trim() || "Untitled item",
        courseId: course.id,
        courseCode: course.code || null,
        courseTitle: course.title,
        courseColor,
        dueDate: item.dueDate,
        weightPercent: effectiveItemWeight(course, item),
        boardColumn: workStatusToColumn(item.workStatus),
        workStatus: item.workStatus,
        score: item.score,
        possible: item.possible,
        itemId: item.id,
      });
    }
  }

  for (const task of tasks) {
    const course = task.courseId ? courseById.get(task.courseId) ?? null : null;
    items.push({
      key: `task:${task.id}`,
      source: "task",
      title: task.title,
      courseId: course ? course.id : null,
      courseCode: course ? course.code || null : null,
      courseTitle: course ? course.title : null,
      courseColor: course ? colors.get(course.id) ?? null : null,
      dueDate: task.dueDate,
      weightPercent: null,
      boardColumn: task.status,
      taskStatus: task.status,
      priority: task.priority,
      taskId: task.id,
      notes: task.notes,
    });
  }

  return items;
}

export function bucketForDate(dueDate: string | null, todayIso: string): DueBucket {
  if (dueDate === null) return "no_date";
  const diff = daysBetween(todayIso, dueDate);
  if (diff < 0) return "overdue";
  if (diff === 0) return "today";
  if (diff <= 7) return "this_week";
  return "later";
}

export function formatRelativeDue(dueDate: string | null, todayIso: string): string {
  if (dueDate === null) return "No date";
  const diff = daysBetween(todayIso, dueDate);
  if (diff < 0) return `Overdue ${-diff}d`;
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  return `In ${diff}d`;
}

function compareActionItems(a: ActionItem, b: ActionItem): number {
  if (a.dueDate !== b.dueDate) {
    if (a.dueDate === null) return 1;
    if (b.dueDate === null) return -1;
    return a.dueDate.localeCompare(b.dueDate);
  }
  const weightDiff = (b.weightPercent ?? 0) - (a.weightPercent ?? 0);
  if (weightDiff !== 0) return weightDiff;
  const prioA = a.priority ? PRIORITY_RANK[a.priority] : 0;
  const prioB = b.priority ? PRIORITY_RANK[b.priority] : 0;
  if (prioB !== prioA) return prioB - prioA;
  return a.title.localeCompare(b.title);
}

export function groupActionItems(
  items: ActionItem[],
  todayIso: string,
  options?: { showDone?: boolean; courseFilter?: string },
): Record<DueBucket, ActionItem[]> {
  const showDone = options?.showDone ?? false;
  const courseFilter = options?.courseFilter;

  const grouped: Record<DueBucket, ActionItem[]> = {
    overdue: [],
    today: [],
    this_week: [],
    later: [],
    no_date: [],
  };

  for (const item of items) {
    if (!showDone && item.boardColumn === "done") continue;
    if (courseFilter && courseFilter !== "all") {
      if (courseFilter === "general") {
        if (item.courseId !== null) continue;
      } else if (item.courseId !== courseFilter) {
        continue;
      }
    }
    grouped[bucketForDate(item.dueDate, todayIso)].push(item);
  }

  for (const bucket of Object.keys(grouped) as DueBucket[]) {
    grouped[bucket].sort(compareActionItems);
  }

  return grouped;
}
