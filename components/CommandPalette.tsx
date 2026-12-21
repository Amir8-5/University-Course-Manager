"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BookOpen,
  CalendarClock,
  CheckCircle2,
  CheckSquare,
  CornerDownLeft,
  GraduationCap,
  Home,
  Plus,
  Search,
  SunMoon,
  Terminal,
} from "lucide-react";
import {
  hasGradePrefix,
  hasTaskPrefix,
  parseQuickGrade,
  parseQuickTask,
  type ParsedQuickGrade,
  type ParsedQuickTask,
} from "@/lib/command-parser";
import { THEME_STORAGE_KEY } from "@/lib/constants";
import { useCoursesStore } from "@/lib/store";
import { useTasksStore } from "@/lib/task-store";
import type { Course, StudentTask, TaskPriority, TaskStatus } from "@/lib/types";
import { THEME_EVENT } from "./ThemeToggle";
import { WinCloseButton, useEscapeKey } from "./WinChrome";

type Props = {
  defaultOpen?: boolean;
  initialQuery?: string;
};

type PaletteGroup = "action" | "course" | "deadline" | "utility";

type PaletteItem = {
  id: string;
  group: PaletteGroup;
  run: () => void;
  quickGrade?: ParsedQuickGrade;
  quickTask?: ParsedQuickTask;
  course?: Course;
  gradeDeadline?: { courseId: string; courseLabel: string; name: string; dueDate: string | null };
  task?: StudentTask;
  utility?: { label: string; hint: string; icon: "home" | "theme" };
};

const GROUP_LABELS: Record<PaletteGroup, string> = {
  action: "Quick Actions",
  course: "Courses",
  deadline: "Deadlines & Tasks",
  utility: "Navigation & Utility",
};

const PRIORITY_BADGE: Record<TaskPriority, { label: string; className: string }> = {
  high: {
    label: "HIGH",
    className: "bg-[var(--win-danger-bg)] text-[var(--win-danger-text)] border-[var(--win-dark)]",
  },
  medium: {
    label: "MED",
    className: "bg-[var(--win-warn-bg)] text-[var(--win-warn-text)] border-[var(--win-dark)]",
  },
  low: {
    label: "LOW",
    className: "bg-[var(--win-face-alt)] text-foreground border-[var(--win-dark)]",
  },
};

const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  todo: "To Do",
  in_progress: "In Prog",
  done: "Done",
};

function formatScore(score: number, possible: number | null): string {
  return possible !== null ? `${score}/${possible}` : `${score}%`;
}

function toggleThemePreference(): "light" | "dark" {
  const root = document.documentElement;
  const isDark = root.classList.contains("dark")
    ? true
    : root.classList.contains("light")
      ? false
      : typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-color-scheme: dark)").matches;
  const next: "light" | "dark" = isDark ? "light" : "dark";
  try {
    localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    /* ignore */
  }
  root.classList.remove("light", "dark");
  root.classList.add(next);
  window.dispatchEvent(new Event(THEME_EVENT));
  return next;
}

export function CommandPalette({ defaultOpen = false, initialQuery = "" }: Props) {
  const router = useRouter();
  const ownerId = useCoursesStore((s) => s.ownerId);
  const courses = useCoursesStore((s) => s.courses);
  const updateGradeItem = useCoursesStore((s) => s.updateGradeItem);
  const addImportedGradeItem = useCoursesStore((s) => s.addImportedGradeItem);
  const tasks = useTasksStore((s) => s.tasks);
  const addTask = useTasksStore((s) => s.addTask);
  const cycleTaskStatus = useTasksStore((s) => s.cycleTaskStatus);

  const [open, setOpen] = useState(defaultOpen);
  const [query, setQuery] = useState(initialQuery);
  const [activeIndex, setActiveIndex] = useState(0);
  const [feedback, setFeedback] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const close = useCallback(() => {
    setOpen(false);
    setFeedback(null);
  }, []);

  const openPalette = useCallback(() => {
    setFeedback(null);
    setActiveIndex(0);
    setOpen(true);
  }, []);

  useEscapeKey(open, close);

  // Global Ctrl+K / Cmd+K shortcut.
  useEffect(() => {
    if (ownerId === null && !defaultOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (open) close();
        else openPalette();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [ownerId, defaultOpen, open, close, openPalette]);

  // Focus search input when modal opens.
  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
  }, [open]);

  const parsedGrade = useMemo(() => parseQuickGrade(query, courses), [query, courses]);
  const parsedTask = useMemo(() => parseQuickTask(query, courses), [query, courses]);

  const results = useMemo<PaletteItem[]>(() => {
    const items: PaletteItem[] = [];
    const q = query.trim();
    const qLower = q.toLowerCase();
    const taskPrefixed = hasTaskPrefix(q);
    const gradePrefixed = hasGradePrefix(q);

    const addTaskAction = () => {
      if (!parsedTask) return;
      items.push({
        id: "action:quick-task",
        group: "action",
        quickTask: parsedTask,
        run: () => {
          addTask({
            title: parsedTask.title,
            courseId: parsedTask.courseId,
            dueDate: parsedTask.dueDate,
            priority: parsedTask.priority,
          });
          const parts = [parsedTask.title];
          if (parsedTask.courseLabel) parts.push(parsedTask.courseLabel);
          if (parsedTask.dueDate) parts.push(`due ${parsedTask.dueDate}`);
          setFeedback(`Added task: ${parts.join(" · ")}`);
          setQuery("");
          setActiveIndex(0);
        },
      });
    };

    const addGradeAction = () => {
      if (!parsedGrade) return;
      items.push({
        id: "action:quick-grade",
        group: "action",
        quickGrade: parsedGrade,
        run: () => {
          if (parsedGrade.isNewItem || parsedGrade.itemId === null) {
            addImportedGradeItem(parsedGrade.courseId, {
              name: parsedGrade.itemName,
              dueDate: null,
              kind: "assignment",
              score: parsedGrade.score,
              possible: parsedGrade.possible,
            });
          } else {
            updateGradeItem(parsedGrade.courseId, parsedGrade.itemId, {
              score: parsedGrade.score,
              possible: parsedGrade.possible,
            });
          }
          const scoreLabel = formatScore(parsedGrade.score, parsedGrade.possible);
          const tag = parsedGrade.isNewItem ? " (new item)" : " (updated)";
          setFeedback(
            `Logged ${scoreLabel} for ${parsedGrade.courseLabel} · ${parsedGrade.itemName}${tag}`,
          );
          setQuery("");
          setActiveIndex(0);
        },
      });
    };

    if (taskPrefixed) {
      addTaskAction();
      addGradeAction();
    } else {
      addGradeAction();
      if (q && !(parsedGrade && gradePrefixed)) {
        addTaskAction();
      }
    }

    // Courses
    const coursePool = q
      ? courses
      : courses.filter((c) => c.status === "in_progress");
    const matchingCourses = coursePool
      .filter((c) => {
        if (!q) return true;
        return (
          c.code.toLowerCase().includes(qLower) ||
          c.title.toLowerCase().includes(qLower) ||
          (c.term?.toLowerCase().includes(qLower) ?? false)
        );
      })
      .slice(0, q ? 6 : 8);

    for (const course of matchingCourses) {
      items.push({
        id: `course:${course.id}`,
        group: "course",
        course,
        run: () => {
          close();
          router.push(`/course/${course.id}`);
        },
      });
    }

    // Upcoming deadlines & tasks
    const activeCourses = courses.filter((c) => c.status === "in_progress");
    const deadlineMatches: PaletteItem[] = [];
    for (const course of activeCourses) {
      const courseLabel = course.code.trim() || course.title;
      for (const item of course.items) {
        const name = item.name.trim() || "Untitled item";
        if (q) {
          const hay = `${courseLabel} ${course.title} ${name}`.toLowerCase();
          if (!hay.includes(qLower)) continue;
        } else if (item.workStatus === "graded") {
          continue;
        }
        deadlineMatches.push({
          id: `grade-item:${course.id}:${item.id}`,
          group: "deadline",
          gradeDeadline: {
            courseId: course.id,
            courseLabel,
            name,
            dueDate: item.dueDate,
          },
          run: () => {
            close();
            router.push(`/course/${course.id}`);
          },
        });
      }
    }
    deadlineMatches.sort((a, b) => {
      const da = a.gradeDeadline?.dueDate ?? "9999-99-99";
      const db = b.gradeDeadline?.dueDate ?? "9999-99-99";
      return da.localeCompare(db);
    });

    const taskMatches: PaletteItem[] = [];
    for (const task of tasks) {
      const linked = task.courseId ? courses.find((c) => c.id === task.courseId) : null;
      const courseLabel = linked ? linked.code.trim() || linked.title : "";
      if (q) {
        const hay = `${courseLabel} ${task.title} ${task.notes}`.toLowerCase();
        if (!hay.includes(qLower)) continue;
      } else if (task.status === "done") {
        continue;
      }
      taskMatches.push({
        id: `task:${task.id}`,
        group: "deadline",
        task,
        run: () => {
          cycleTaskStatus(task.id);
          setFeedback(`Updated status for "${task.title}"`);
        },
      });
    }
    taskMatches.sort((a, b) => {
      const da = a.task?.dueDate ?? "9999-99-99";
      const db = b.task?.dueDate ?? "9999-99-99";
      return da.localeCompare(db);
    });

    items.push(...deadlineMatches.slice(0, q ? 5 : 4), ...taskMatches.slice(0, q ? 5 : 4));

    // Utility actions
    const utilities: Array<{
      id: string;
      label: string;
      hint: string;
      keywords: string;
      icon: "home" | "theme";
      run: () => void;
    }> = [
      {
        id: "util:dashboard",
        label: "Go to Dashboard",
        hint: "/",
        keywords: "dashboard home overview gpa",
        icon: "home",
        run: () => {
          close();
          router.push("/");
        },
      },
      {
        id: "util:theme",
        label: "Toggle Theme",
        hint: "Light / Dark",
        keywords: "toggle theme dark light mode color appearance",
        icon: "theme",
        run: () => {
          const next = toggleThemePreference();
          setFeedback(`Switched theme to ${next} mode.`);
        },
      },
    ];

    for (const util of utilities) {
      if (q && !`${util.label} ${util.keywords}`.toLowerCase().includes(qLower)) continue;
      items.push({
        id: util.id,
        group: "utility",
        utility: { label: util.label, hint: util.hint, icon: util.icon },
        run: util.run,
      });
    }

    return items;
  }, [
    query,
    courses,
    tasks,
    parsedGrade,
    parsedTask,
    addTask,
    addImportedGradeItem,
    updateGradeItem,
    cycleTaskStatus,
    close,
    router,
  ]);

  const safeActiveIndex = results.length === 0 ? 0 : Math.min(activeIndex, results.length - 1);

  useEffect(() => {
    if (!open) return;
    itemRefs.current[safeActiveIndex]?.scrollIntoView?.({ block: "nearest" });
  }, [open, safeActiveIndex]);

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (results.length > 0) setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (results.length > 0) setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      results[safeActiveIndex]?.run();
    }
  };

  if (!defaultOpen && ownerId === null) {
    return null;
  }

  // Group results while preserving flat indices for keyboard navigation.
  const sections: Array<{ group: PaletteGroup; entries: Array<{ item: PaletteItem; index: number }> }> = [];
  results.forEach((item, index) => {
    const last = sections[sections.length - 1];
    if (last && last.group === item.group) {
      last.entries.push({ item, index });
    } else {
      sections.push({ group: item.group, entries: [{ item, index }] });
    }
  });

  return (
    <>
      <button
        type="button"
        onClick={openPalette}
        className="win-btn px-2.5 py-1 text-xs"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Open quick command palette"
      >
        <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Quick</span>
        <kbd className="win-status-pane font-mono text-[10px] py-0 px-1.5 leading-tight">
          Ctrl+K
        </kbd>
      </button>

      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 p-4 pt-[10vh]"
          role="presentation"
          onClick={close}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="command-palette-title"
            className="win-window w-full max-w-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="win-titlebar">
              <div className="flex items-center gap-2 min-w-0">
                <Terminal className="h-4 w-4 shrink-0" aria-hidden="true" />
                <h2 id="command-palette-title" className="font-mono text-xs sm:text-sm truncate">
                  COMMAND_PALETTE.EXE — QUICK COMMANDS
                </h2>
              </div>
              <WinCloseButton onClick={close} label="Close command palette" />
            </div>

            <div className="p-3 flex flex-col gap-2.5">
              <div className="win-inset flex items-center gap-2 px-2.5 py-2 bg-[var(--win-well)]">
                <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <input
                  ref={inputRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActiveIndex(0);
                  }}
                  onKeyDown={handleInputKeyDown}
                  placeholder="Jump to a course, add a task, or log a grade..."
                  aria-label="Command input"
                  aria-controls="command-palette-results"
                  aria-activedescendant={results[safeActiveIndex]?.id}
                  autoFocus
                  className="w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
                />
              </div>

              {feedback ? (
                <div
                  role="status"
                  className="flex items-center gap-2 border-2 border-[var(--win-dark)] bg-[var(--win-success-bg)] px-2.5 py-1.5 text-xs font-bold text-[var(--win-success-text)]"
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{feedback}</span>
                </div>
              ) : null}

              <div
                id="command-palette-results"
                role="listbox"
                aria-label="Command results"
                className="win-inset max-h-[52vh] overflow-y-auto bg-[var(--win-well)] p-1.5 flex flex-col gap-2"
              >
                {sections.length === 0 ? (
                  <p className="px-3 py-6 text-center text-xs font-bold text-muted-foreground">
                    No matching commands or items.
                  </p>
                ) : (
                  sections.map((section) => (
                    <div key={section.group} className="flex flex-col gap-0.5">
                      <div className="px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                        {GROUP_LABELS[section.group]}
                      </div>
                      {section.entries.map(({ item, index }) => {
                        const active = index === safeActiveIndex;
                        const rowClass = `w-full flex items-center justify-between gap-2 px-2.5 py-2 text-left text-xs cursor-pointer border ${
                          active
                            ? "bg-primary text-primary-foreground border-[var(--win-dark)]"
                            : "text-foreground border-transparent hover:bg-[var(--win-face)]"
                        }`;
                        const mutedClass = active ? "text-primary-foreground/80" : "text-muted-foreground";

                        return (
                          <button
                            key={item.id}
                            id={item.id}
                            ref={(el) => {
                              itemRefs.current[index] = el;
                            }}
                            type="button"
                            role="option"
                            aria-selected={active}
                            onMouseEnter={() => setActiveIndex(index)}
                            onClick={item.run}
                            className={rowClass}
                          >
                            {item.quickGrade ? (
                              <>
                                <div className="flex items-center gap-2 min-w-0">
                                  <GraduationCap className="h-4 w-4 shrink-0" aria-hidden="true" />
                                  <span className="font-black uppercase shrink-0">Log Grade</span>
                                  <span className="win-status-pane font-mono text-[10px] py-0 px-1.5 text-foreground shrink-0">
                                    {item.quickGrade.courseLabel}
                                  </span>
                                  <span className="truncate font-bold">{item.quickGrade.itemName}</span>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span className="font-mono font-black">
                                    {formatScore(item.quickGrade.score, item.quickGrade.possible)}
                                  </span>
                                  <span
                                    className={`border px-1.5 py-0.5 font-mono text-[10px] font-black uppercase ${
                                      item.quickGrade.isNewItem
                                        ? "bg-[var(--win-warn-bg)] text-[var(--win-warn-text)] border-[var(--win-dark)]"
                                        : "bg-[var(--win-success-bg)] text-[var(--win-success-text)] border-[var(--win-dark)]"
                                    }`}
                                  >
                                    {item.quickGrade.isNewItem ? "New item" : "Update"}
                                  </span>
                                </div>
                              </>
                            ) : item.quickTask ? (
                              <>
                                <div className="flex items-center gap-2 min-w-0">
                                  <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                                  <span className="font-black uppercase shrink-0">Quick Add Task</span>
                                  <span className="truncate font-bold">{item.quickTask.title}</span>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {item.quickTask.courseLabel ? (
                                    <span className="win-status-pane font-mono text-[10px] py-0 px-1.5 text-foreground">
                                      {item.quickTask.courseLabel}
                                    </span>
                                  ) : null}
                                  {item.quickTask.dueDate ? (
                                    <span className="win-status-pane font-mono text-[10px] py-0 px-1.5 text-foreground">
                                      {item.quickTask.dueDate}
                                    </span>
                                  ) : null}
                                  <span
                                    className={`border px-1.5 py-0.5 font-mono text-[10px] font-black uppercase ${
                                      PRIORITY_BADGE[item.quickTask.priority].className
                                    }`}
                                  >
                                    {PRIORITY_BADGE[item.quickTask.priority].label}
                                  </span>
                                </div>
                              </>
                            ) : item.course ? (
                              <>
                                <div className="flex items-center gap-2 min-w-0">
                                  <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
                                  {item.course.code ? (
                                    <span className="font-mono font-black shrink-0">{item.course.code}</span>
                                  ) : null}
                                  <span className="truncate font-bold">{item.course.title}</span>
                                </div>
                                <span className={`font-mono text-[10px] uppercase shrink-0 ${mutedClass}`}>
                                  {item.course.status.replace("_", " ")}
                                </span>
                              </>
                            ) : item.gradeDeadline ? (
                              <>
                                <div className="flex items-center gap-2 min-w-0">
                                  <CalendarClock className="h-4 w-4 shrink-0" aria-hidden="true" />
                                  <span className="font-mono font-black shrink-0">
                                    {item.gradeDeadline.courseLabel}
                                  </span>
                                  <span className="truncate font-bold">{item.gradeDeadline.name}</span>
                                </div>
                                <span className={`font-mono text-[10px] shrink-0 ${mutedClass}`}>
                                  {item.gradeDeadline.dueDate ?? "No date"}
                                </span>
                              </>
                            ) : item.task ? (
                              <>
                                <div className="flex items-center gap-2 min-w-0">
                                  <CheckSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
                                  <span className="truncate font-bold">{item.task.title}</span>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {item.task.dueDate ? (
                                    <span className={`font-mono text-[10px] ${mutedClass}`}>
                                      {item.task.dueDate}
                                    </span>
                                  ) : null}
                                  <span className="win-status-pane font-mono text-[10px] py-0 px-1.5 text-foreground">
                                    {TASK_STATUS_LABEL[item.task.status]}
                                  </span>
                                </div>
                              </>
                            ) : item.utility ? (
                              <>
                                <div className="flex items-center gap-2 min-w-0">
                                  {item.utility.icon === "home" ? (
                                    <Home className="h-4 w-4 shrink-0" aria-hidden="true" />
                                  ) : (
                                    <SunMoon className="h-4 w-4 shrink-0" aria-hidden="true" />
                                  )}
                                  <span className="font-bold">{item.utility.label}</span>
                                </div>
                                <span className={`inline-flex items-center gap-1 font-mono text-[10px] shrink-0 ${mutedClass}`}>
                                  {item.utility.hint}
                                  <CornerDownLeft className="h-3 w-3" aria-hidden="true" />
                                </span>
                              </>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-[var(--win-shadow)] bg-[var(--win-face)] px-3 py-1.5 font-mono text-[10px] text-muted-foreground">
              <span>add CSC384 A2 due fri !high · grade CSC384 Quiz 3 9/10</span>
              <span>↑↓ navigate · ↵ run</span>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
