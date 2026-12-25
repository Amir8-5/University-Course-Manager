"use client";

import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  Columns3,
  ListTodo,
  Plus,
  Trash2,
} from "lucide-react";
import {
  buildActionItems,
  formatRelativeDue,
  groupActionItems,
  toIsoDate,
  type ActionBoardColumn,
  type ActionItem,
  type DueBucket,
} from "@/lib/action-hub";
import { useCoursesStore } from "@/lib/store";
import { useTasksStore } from "@/lib/task-store";
import type { TaskPriority, WorkStatus } from "@/lib/types";
import { WinTitleBar, WinTitleDragGrip } from "./DraggableWindowBoard";
import { WinDecorativeControls } from "./WinChrome";

type ActionHubView = "list" | "board" | "calendar";

type Props = {
  defaultView?: ActionHubView;
  toolbarExtra?: ReactNode;
};

const BUCKET_META: { key: DueBucket; label: string; badgeClass: string }[] = [
  { key: "overdue", label: "Overdue", badgeClass: "win-pill-danger" },
  { key: "today", label: "Today", badgeClass: "win-pill-warn" },
  { key: "this_week", label: "This Week", badgeClass: "border border-[var(--win-dark)] bg-accent text-accent-foreground" },
  { key: "later", label: "Later", badgeClass: "border border-[var(--win-dark)] bg-muted text-foreground" },
  { key: "no_date", label: "No Date", badgeClass: "border border-[var(--win-dark)] bg-[var(--win-face-alt)] text-muted-foreground" },
];

const BOARD_COLUMNS: { key: ActionBoardColumn; label: string }[] = [
  { key: "todo", label: "To Do" },
  { key: "in_progress", label: "In Progress" },
  { key: "done", label: "Done / Submitted" },
];

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const NEXT_WORK_STATUS: Record<WorkStatus, WorkStatus> = {
  todo: "in_progress",
  in_progress: "submitted",
  submitted: "todo",
  graded: "todo",
};

const STATUS_LABEL: Record<ActionBoardColumn, string> = {
  todo: "To Do",
  in_progress: "In Progress",
  done: "Done",
};

function matchesCourseFilter(item: ActionItem, courseFilter: string): boolean {
  if (courseFilter === "all") return true;
  if (courseFilter === "general") return item.courseId === null;
  return item.courseId === courseFilter;
}

function formatWeight(weight: number): string {
  return `${weight.toFixed(weight % 1 === 0 ? 0 : 1)}%`;
}

function StatusIcon({ item }: { item: ActionItem }) {
  if (item.boardColumn === "done") return <Check className="h-3.5 w-3.5 stroke-[3]" aria-hidden="true" />;
  if (item.boardColumn === "in_progress") return <Clock className="h-3.5 w-3.5 stroke-[2.5]" aria-hidden="true" />;
  return <Circle className="h-3.5 w-3.5 stroke-[2.5]" aria-hidden="true" />;
}

function statusButtonClass(item: ActionItem): string {
  if (item.workStatus === "graded") return "win-pill-success";
  if (item.boardColumn === "done") return "border-[1.5px] border-[var(--win-dark)] bg-accent text-accent-foreground";
  if (item.boardColumn === "in_progress") return "win-pill-warn";
  return "border-[1.5px] border-[var(--win-dark)] bg-[var(--win-well)] text-muted-foreground hover:bg-accent hover:text-accent-foreground";
}

function ItemMetaBadge({ item }: { item: ActionItem }) {
  if (item.source === "grade_item" && item.weightPercent !== null) {
    const heavy = item.weightPercent >= 10;
    return (
      <span
        className={`shrink-0 px-1.5 py-0.5 font-mono text-[11px] font-black tabular-nums ${
          heavy ? "win-pill-warn" : "border border-[var(--win-dark)] bg-[var(--win-face-alt)] text-foreground"
        }`}
      >
        {formatWeight(item.weightPercent)}
      </span>
    );
  }
  const priority = item.priority ?? "medium";
  const label = priority === "high" ? "HIGH" : priority === "medium" ? "MED" : "LOW";
  const cls =
    priority === "high"
      ? "win-pill-danger"
      : priority === "medium"
        ? "win-pill-warn"
        : "border border-[var(--win-dark)] bg-[var(--win-face-alt)] text-muted-foreground";
  return (
    <span className={`shrink-0 px-1.5 py-0.5 font-mono text-[11px] font-black uppercase ${cls}`}>
      {label}
    </span>
  );
}

function CourseBadge({ item }: { item: ActionItem }) {
  const label = item.courseCode || item.courseTitle || "GENERAL";
  return (
    <span
      className="inline-flex max-w-[8rem] shrink-0 items-center gap-1.5 truncate border border-[var(--win-dark)] bg-[var(--win-face-alt)] px-1.5 py-0.5 font-mono text-[11px] font-black uppercase text-foreground"
      style={item.courseColor ? { borderLeftWidth: "4px", borderLeftColor: item.courseColor } : undefined}
    >
      <span className="truncate">{label}</span>
    </span>
  );
}

function buildMonthCells(year: number, month: number): { iso: string; day: number; inMonth: boolean }[] {
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const totalCells = Math.ceil((firstDay + daysInMonth) / 7) * 7;
  const cells: { iso: string; day: number; inMonth: boolean }[] = [];

  for (let i = 0; i < totalCells; i++) {
    const date = new Date(year, month, 1 - firstDay + i);
    cells.push({
      iso: toIsoDate(date),
      day: date.getDate(),
      inMonth: date.getMonth() === month,
    });
  }
  return cells;
}

export function ActionHub({ defaultView = "list", toolbarExtra }: Props) {
  const courses = useCoursesStore((s) => s.courses);
  const updateGradeItem = useCoursesStore((s) => s.updateGradeItem);
  const tasks = useTasksStore((s) => s.tasks);
  const addTask = useTasksStore((s) => s.addTask);
  const updateTask = useTasksStore((s) => s.updateTask);
  const cycleTaskStatus = useTasksStore((s) => s.cycleTaskStatus);
  const removeTask = useTasksStore((s) => s.removeTask);

  const [view, setView] = useState<ActionHubView>(defaultView);
  const [courseFilter, setCourseFilter] = useState<string>("all");
  const [showDone, setShowDone] = useState(false);

  const [taskTitle, setTaskTitle] = useState("");
  const [taskCourseId, setTaskCourseId] = useState("");
  const [taskDueDate, setTaskDueDate] = useState("");
  const [taskPriority, setTaskPriority] = useState<TaskPriority>("medium");

  const todayIso = useMemo(() => toIsoDate(), []);
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);

  const activeCourses = useMemo(
    () => courses.filter((c) => c.status === "in_progress"),
    [courses],
  );
  const items = useMemo(() => buildActionItems(courses, tasks), [courses, tasks]);
  const allGrouped = useMemo(() => groupActionItems(items, todayIso, { showDone: false }), [items, todayIso]);
  const listGrouped = useMemo(
    () => groupActionItems(items, todayIso, { showDone, courseFilter }),
    [items, todayIso, showDone, courseFilter],
  );

  const filteredItems = useMemo(
    () => items.filter((item) => matchesCourseFilter(item, courseFilter)),
    [items, courseFilter],
  );

  const itemsByDate = useMemo(() => {
    const map = new Map<string, ActionItem[]>();
    for (const item of filteredItems) {
      if (!item.dueDate) continue;
      const list = map.get(item.dueDate) ?? [];
      list.push(item);
      map.set(item.dueDate, list);
    }
    return map;
  }, [filteredItems]);

  const openCount = useMemo(() => items.filter((i) => i.boardColumn !== "done").length, [items]);
  const overdueCount = allGrouped.overdue.length;
  const thisWeekCount = allGrouped.today.length + allGrouped.this_week.length;

  const monthCells = useMemo(
    () => buildMonthCells(calendarMonth.year, calendarMonth.month),
    [calendarMonth.year, calendarMonth.month],
  );
  const monthLabel = useMemo(
    () =>
      new Date(calendarMonth.year, calendarMonth.month, 1).toLocaleDateString(undefined, {
        month: "long",
        year: "numeric",
      }),
    [calendarMonth.year, calendarMonth.month],
  );
  const selectedDayItems = itemsByDate.get(selectedDate) ?? [];

  const handleAddTask = (e: FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    addTask({
      title: taskTitle,
      courseId: taskCourseId || null,
      dueDate: taskDueDate || null,
      priority: taskPriority,
    });
    setTaskTitle("");
  };

  const handleToggleItem = (item: ActionItem) => {
    if (item.source === "task" && item.taskId) {
      cycleTaskStatus(item.taskId);
      return;
    }
    if (item.source === "grade_item" && item.courseId && item.itemId && item.workStatus) {
      if (item.workStatus === "graded" && item.score !== null && item.score !== undefined) return;
      updateGradeItem(item.courseId, item.itemId, {
        workStatus: NEXT_WORK_STATUS[item.workStatus],
      });
    }
  };

  const handleMoveColumn = (item: ActionItem, target: ActionBoardColumn) => {
    if (item.source === "task" && item.taskId) {
      updateTask(item.taskId, { status: target });
      return;
    }
    if (item.source === "grade_item" && item.courseId && item.itemId) {
      const nextStatus: WorkStatus =
        target === "done"
          ? item.score !== null && item.score !== undefined
            ? "graded"
            : "submitted"
          : target;
      updateGradeItem(item.courseId, item.itemId, { workStatus: nextStatus });
    }
  };

  const shiftMonth = (delta: number) => {
    setCalendarMonth((prev) => {
      const d = new Date(prev.year, prev.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  };

  const jumpToToday = () => {
    const now = new Date();
    setCalendarMonth({ year: now.getFullYear(), month: now.getMonth() });
    setSelectedDate(todayIso);
  };

  const renderItemTitle = (item: ActionItem) =>
    item.source === "grade_item" && item.courseId ? (
      <Link
        href={`/course/${item.courseId}`}
        className={`truncate font-bold text-foreground hover:underline ${
          item.boardColumn === "done" ? "text-muted-foreground line-through" : ""
        }`}
      >
        {item.title}
      </Link>
    ) : (
      <span
        className={`truncate font-bold text-foreground ${
          item.boardColumn === "done" ? "text-muted-foreground line-through" : ""
        }`}
      >
        {item.title}
      </span>
    );

  const renderToggleButton = (item: ActionItem) => {
    const lockedGraded = item.source === "grade_item" && item.workStatus === "graded" && item.score !== null;
    if (lockedGraded) {
      return (
        <span
          className="win-pill-success inline-flex shrink-0 items-center gap-1 px-1.5 py-0.5 font-mono text-[10px] font-black uppercase"
          title="Graded (score recorded)"
        >
          <Check className="h-3 w-3 stroke-[3]" aria-hidden="true" />
          Graded
        </span>
      );
    }
    const label =
      item.source === "task"
        ? `Cycle status for ${item.title} (currently ${STATUS_LABEL[item.boardColumn]})`
        : `Cycle status for ${item.title} (currently ${item.workStatus ?? item.boardColumn})`;
    return (
      <button
        type="button"
        onClick={() => handleToggleItem(item)}
        aria-label={label}
        title={label}
        className={`inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center transition-colors ${statusButtonClass(item)}`}
      >
        <StatusIcon item={item} />
      </button>
    );
  };

  const totalListItems = BUCKET_META.reduce((sum, b) => sum + listGrouped[b.key].length, 0);

  return (
    <section className="win-window" aria-labelledby="action-hub-heading">
      <WinTitleBar>
        <div className="flex items-center gap-2 min-w-0">
          <WinTitleDragGrip />
          <ListTodo className="h-4 w-4 shrink-0" aria-hidden="true" />
          <h2 id="action-hub-heading" className="truncate font-mono text-xs sm:text-sm">
            ACTION_HUB.EXE — DEADLINES &amp; TASKS
          </h2>
        </div>
        <WinDecorativeControls />
      </WinTitleBar>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[var(--win-dark)] bg-[var(--win-face-alt)] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Action hub views">
          <button
            type="button"
            aria-pressed={view === "list"}
            onClick={() => setView("list")}
            className={`win-btn px-2.5 py-1 text-xs ${view === "list" ? "win-btn-primary" : ""}`}
          >
            <ListTodo className="h-3.5 w-3.5" aria-hidden="true" />
            Upcoming
          </button>
          <button
            type="button"
            aria-pressed={view === "board"}
            onClick={() => setView("board")}
            className={`win-btn px-2.5 py-1 text-xs ${view === "board" ? "win-btn-primary" : ""}`}
          >
            <Columns3 className="h-3.5 w-3.5" aria-hidden="true" />
            Board
          </button>
          <button
            type="button"
            aria-pressed={view === "calendar"}
            onClick={() => setView("calendar")}
            className={`win-btn px-2.5 py-1 text-xs ${view === "calendar" ? "win-btn-primary" : ""}`}
          >
            <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
            Calendar
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={courseFilter}
            onChange={(e) => setCourseFilter(e.target.value)}
            aria-label="Filter by course"
            className="win-input py-1 text-xs font-bold uppercase"
          >
            <option value="all">All</option>
            <option value="general">General</option>
            {activeCourses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code || c.title}
              </option>
            ))}
          </select>

          {view === "list" ? (
            <label className="flex cursor-pointer items-center gap-1.5 text-xs font-bold uppercase text-foreground">
              <input
                type="checkbox"
                checked={showDone}
                onChange={(e) => setShowDone(e.target.checked)}
                className="win-checkbox"
              />
              <span>Show done</span>
            </label>
          ) : null}

          {toolbarExtra}
        </div>
      </div>

      {/* Inline Quick-Add Form */}
      <form
        onSubmit={handleAddTask}
        className="flex flex-wrap items-center gap-2 border-b-2 border-[var(--win-shadow)] bg-[var(--win-face)] px-4 py-2.5"
      >
        <input
          value={taskTitle}
          onChange={(e) => setTaskTitle(e.target.value)}
          placeholder="Quick-add task, reading, or reminder..."
          aria-label="Task title"
          className="win-input min-w-[12rem] flex-1 py-1.5 text-sm"
        />
        <select
          value={taskCourseId}
          onChange={(e) => setTaskCourseId(e.target.value)}
          aria-label="Task course"
          className="win-input py-1.5 text-xs font-bold"
        >
          <option value="">General</option>
          {activeCourses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.code || c.title}
            </option>
          ))}
        </select>
        <input
          type="date"
          value={taskDueDate}
          onChange={(e) => setTaskDueDate(e.target.value)}
          aria-label="Task due date"
          className="win-input py-1.5 font-mono text-xs"
        />
        <select
          value={taskPriority}
          onChange={(e) => setTaskPriority(e.target.value as TaskPriority)}
          aria-label="Task priority"
          className="win-input py-1.5 text-xs font-bold uppercase"
        >
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
        </select>
        <button type="submit" className="win-btn win-btn-primary py-1.5 text-xs">
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          Add
        </button>
      </form>

      {/* Active View Content */}
      <div className="p-4">
        {view === "list" ? (
          totalListItems === 0 ? (
            <div className="win-well px-6 py-10 text-center">
              <p className="text-sm font-black uppercase text-foreground">All caught up!</p>
              <p className="mt-1 text-xs text-muted-foreground">
                No matching deadlines or tasks. Add one above or switch filters.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {BUCKET_META.map(({ key, label, badgeClass }) => {
                const bucketItems = listGrouped[key];
                if (bucketItems.length === 0) return null;
                return (
                  <div key={key} className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 font-mono text-[11px] font-black uppercase ${badgeClass}`}>
                        {label}
                      </span>
                      <span className="font-mono text-xs font-bold text-muted-foreground">
                        {bucketItems.length}
                      </span>
                    </div>
                    <ul className="win-well divide-y divide-[var(--win-shadow)]">
                      {bucketItems.map((item) => (
                        <li
                          key={item.key}
                          className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm hover:bg-[color-mix(in_srgb,var(--accent)_18%,var(--win-well))]"
                        >
                          {renderToggleButton(item)}
                          <CourseBadge item={item} />
                          <div className="min-w-0 flex-1">{renderItemTitle(item)}</div>
                          <ItemMetaBadge item={item} />
                          <span className="shrink-0 font-mono text-xs font-bold tabular-nums text-muted-foreground">
                            {formatRelativeDue(item.dueDate, todayIso)}
                          </span>
                          {item.source === "task" && item.taskId ? (
                            <button
                              type="button"
                              onClick={() => removeTask(item.taskId!)}
                              aria-label={`Delete task ${item.title}`}
                              title="Delete task"
                              className="win-btn win-btn-danger win-btn-icon min-h-7 min-w-7 p-1"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          )
        ) : null}

        {view === "board" ? (
          <div className="grid gap-3 md:grid-cols-3">
            {BOARD_COLUMNS.map((col, colIndex) => {
              const colItems = filteredItems.filter((i) => i.boardColumn === col.key);
              const prevCol = colIndex > 0 ? BOARD_COLUMNS[colIndex - 1] : null;
              const nextCol = colIndex < BOARD_COLUMNS.length - 1 ? BOARD_COLUMNS[colIndex + 1] : null;
              return (
                <div key={col.key} className="win-panel flex flex-col">
                  <div className="flex items-center justify-between border-b-2 border-[var(--win-dark)] bg-[var(--win-face)] px-3 py-2">
                    <h3 className="text-xs font-black uppercase tracking-wider text-foreground">
                      {col.label}
                    </h3>
                    <span className="win-status-pane font-mono text-[11px] font-black text-foreground">
                      {colItems.length}
                    </span>
                  </div>
                  <div className="flex-1 space-y-2 p-2.5">
                    {colItems.length === 0 ? (
                      <p className="win-well px-3 py-5 text-center text-xs font-bold uppercase text-muted-foreground">
                        Empty
                      </p>
                    ) : (
                      colItems.map((item) => (
                        <article key={item.key} className="win-well space-y-2 p-2.5 text-sm">
                          <div className="flex items-center justify-between gap-2">
                            <CourseBadge item={item} />
                            <ItemMetaBadge item={item} />
                          </div>
                          <div className="min-w-0">{renderItemTitle(item)}</div>
                          <div className="flex items-center justify-between gap-2 pt-1">
                            <span className="font-mono text-[11px] font-bold text-muted-foreground">
                              {formatRelativeDue(item.dueDate, todayIso)}
                            </span>
                            <div className="flex items-center gap-1">
                              {prevCol ? (
                                <button
                                  type="button"
                                  onClick={() => handleMoveColumn(item, prevCol.key)}
                                  aria-label={`Move ${item.title} to ${prevCol.label}`}
                                  title={`Move to ${prevCol.label}`}
                                  className="win-btn win-btn-icon min-h-6 min-w-6 p-0.5"
                                >
                                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              ) : null}
                              {nextCol ? (
                                <button
                                  type="button"
                                  onClick={() => handleMoveColumn(item, nextCol.key)}
                                  aria-label={`Move ${item.title} to ${nextCol.label}`}
                                  title={`Move to ${nextCol.label}`}
                                  className="win-btn win-btn-icon min-h-6 min-w-6 p-0.5"
                                >
                                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              ) : null}
                              {item.source === "task" && item.taskId ? (
                                <button
                                  type="button"
                                  onClick={() => removeTask(item.taskId!)}
                                  aria-label={`Delete task ${item.title}`}
                                  title="Delete task"
                                  className="win-btn win-btn-danger win-btn-icon min-h-6 min-w-6 p-0.5"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              ) : null}
                            </div>
                          </div>
                        </article>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}

        {view === "calendar" ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-mono text-sm font-black uppercase text-foreground">{monthLabel}</h3>
              <div className="flex items-center gap-1.5">
                <button type="button" onClick={() => shiftMonth(-1)} className="win-btn px-2 py-1 text-xs">
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Prev
                </button>
                <button type="button" onClick={jumpToToday} className="win-btn px-2 py-1 text-xs">
                  Today
                </button>
                <button type="button" onClick={() => shiftMonth(1)} className="win-btn px-2 py-1 text-xs">
                  Next
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="win-well overflow-x-auto">
              <div className="grid min-w-[34rem] grid-cols-7 border-b-2 border-[var(--win-dark)] bg-[var(--win-face-alt)]">
                {WEEKDAYS.map((day) => (
                  <div
                    key={day}
                    className="border-r border-[var(--win-shadow)] px-2 py-1.5 text-center font-mono text-[11px] font-black uppercase text-foreground last:border-r-0"
                  >
                    {day}
                  </div>
                ))}
              </div>
              <div className="grid min-w-[34rem] grid-cols-7">
                {monthCells.map((cell) => {
                  const dayItems = itemsByDate.get(cell.iso) ?? [];
                  const isToday = cell.iso === todayIso;
                  const isSelected = cell.iso === selectedDate;
                  const overflow = dayItems.length - 3;
                  return (
                    <button
                      key={cell.iso}
                      type="button"
                      onClick={() => setSelectedDate(cell.iso)}
                      aria-pressed={isSelected}
                      aria-label={`${cell.iso}${dayItems.length ? `, ${dayItems.length} items` : ""}`}
                      className={`flex min-h-[4.5rem] cursor-pointer flex-col gap-1 border-b border-r border-[var(--win-shadow)] p-1.5 text-left align-top transition-colors ${
                        !cell.inMonth ? "bg-[var(--win-zebra)] opacity-60" : "bg-[var(--win-well)]"
                      } ${isSelected ? "outline-2 -outline-offset-2 outline-primary bg-[color-mix(in_srgb,var(--accent)_22%,var(--win-well))]" : "hover:bg-[color-mix(in_srgb,var(--accent)_14%,var(--win-well))]"}`}
                    >
                      <span
                        className={`inline-flex h-5 min-w-5 items-center justify-center px-1 font-mono text-[11px] font-black ${
                          isToday ? "bg-primary text-primary-foreground" : "text-foreground"
                        }`}
                      >
                        {cell.day}
                      </span>
                      <div className="w-full space-y-0.5">
                        {dayItems.slice(0, 3).map((item) => (
                          <div
                            key={item.key}
                            className="truncate border border-[var(--win-dark)] bg-[var(--win-face-alt)] px-1 py-0.5 font-mono text-[10px] font-bold text-foreground"
                            style={
                              item.courseColor
                                ? { borderLeftWidth: "3px", borderLeftColor: item.courseColor }
                                : undefined
                            }
                          >
                            {item.title}
                          </div>
                        ))}
                        {overflow > 0 ? (
                          <span className="block font-mono text-[10px] font-black text-muted-foreground">
                            +{overflow}
                          </span>
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="win-panel space-y-2 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-mono text-xs font-black uppercase text-foreground">
                  Due on {selectedDate} ({selectedDayItems.length})
                </h4>
                <button
                  type="button"
                  onClick={() => setTaskDueDate(selectedDate)}
                  className="win-btn px-2 py-1 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Prefill date in quick-add
                </button>
              </div>
              {selectedDayItems.length === 0 ? (
                <p className="text-xs font-bold text-muted-foreground">Nothing due on this day.</p>
              ) : (
                <ul className="win-well divide-y divide-[var(--win-shadow)]">
                  {selectedDayItems.map((item) => (
                    <li key={item.key} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                      {renderToggleButton(item)}
                      <CourseBadge item={item} />
                      <div className="min-w-0 flex-1">{renderItemTitle(item)}</div>
                      <ItemMetaBadge item={item} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}
      </div>

      {/* Status Bar */}
      <div className="win-statusbar">
        <div className="flex flex-wrap items-center gap-2">
          <span className="win-status-pane">OPEN: {openCount}</span>
          <span className={`win-status-pane ${overdueCount > 0 ? "win-pill-danger font-black" : ""}`}>
            OVERDUE: {overdueCount}
          </span>
          <span className="win-status-pane">THIS WEEK: {thisWeekCount}</span>
        </div>
        <span className="win-status-pane uppercase">{view} VIEW</span>
      </div>
    </section>
  );
}
