"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CalendarPlus,
  FolderPlus,
  FilePlus2,
  Play,
  SlidersHorizontal,
  Trash2,
  AlertTriangle,
  Award,
  Table2,
} from "lucide-react";
import type { CourseStatus } from "@/lib/types";
import { useCoursesStore } from "@/lib/store";
import { useGpaScaleStore } from "@/lib/gpa-store";
import {
  getCourseGradePercent,
  percentToGpaPoints,
  percentToLetterGrade,
} from "@/lib/grades";
import { gradeCourseModel, isStandalone, schemeAheadModel } from "@/lib/grading/course";
import { GradeItemRow } from "./GradeItemRow";
import { CategorySection } from "./CategorySection";
import { GradingSettings } from "./GradingSettings";
import { WhatDoINeed } from "./WhatDoINeed";
import { SyllabusImportDialog } from "./SyllabusImportDialog";
import { ShareGradingDialog } from "./ShareGradingDialog";
import { LoadError } from "./LoadError";
import { WinDecorativeControls } from "./WinChrome";
import {
  DraggableWindowBoard,
  WinTitleBar,
  WinTitleDragGrip,
  useWindowMoveControls,
  type WindowBoardItem,
} from "./DraggableWindowBoard";
import { CreditHoursInput } from "./CreditHoursInput";
import { DraftTextInput } from "./DraftTextInput";
import { TermPicker } from "./TermPicker";
import { WinNumberInput } from "./WinNumberInput";
import CourseLoading from "@/app/course/[id]/loading";
import type { EventAttributes } from "ics";

type Props = { courseId: string };

/** Renders the Back to Dashboard button inside the Course Properties toolbar only when it is the top window. */
function MetaTopBackButton() {
  const ctx = useWindowMoveControls();
  if (ctx && !ctx.isFirst) return null;
  return (
    <Link href="/" className="win-btn">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      Dashboard
    </Link>
  );
}

export function CourseDetail({ courseId }: Props) {
  const router = useRouter();
  const course = useCoursesStore((s) => s.courses.find((c) => c.id === courseId));
  const loadStatus = useCoursesStore((s) => s.loadStatus);
  const updateCourseMeta = useCoursesStore((s) => s.updateCourseMeta);
  const removeCourse = useCoursesStore((s) => s.removeCourse);
  const addGradeItem = useCoursesStore((s) => s.addGradeItem);
  const addCategory = useCoursesStore((s) => s.addCategory);
  const grades = useGpaScaleStore((s) => s.grades);

  if (!course && loadStatus === "loading") return <CourseLoading />;
  if (!course && loadStatus === "error") return <LoadError />;

  if (!course) {
    return (
      <main id="main-content" className="mx-auto w-full max-w-xl flex-1 px-4 py-16 sm:px-6">
        <div className="win-window">
          <div className="win-titlebar">
            <span className="font-mono text-xs">404_NOT_FOUND.EXE</span>
            <WinDecorativeControls />
          </div>
          <div className="p-6 text-center">
            <h1 className="text-2xl font-black uppercase text-foreground">Course not found</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              This course may have been deleted or moved.
            </p>
            <Link href="/" className="win-btn win-btn-primary mt-5">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to dashboard
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const displayPercent = getCourseGradePercent(course);
  const result = gradeCourseModel(course);
  const avg = course.status === "completed" ? displayPercent : result.grade;
  const ahead = course.status === "in_progress" ? schemeAheadModel(course) : null;
  const standaloneItems = course.items.filter((i) => isStandalone(i, course.grading));
  const categoryResults = new Map(result.scheme.categories.map((r) => [r.categoryId, r]));
  const categoryNames = new Map(course.grading.categories.map((c) => [c.id, c.name]));
  const weightTotal = result.scheme.totalWeight;
  const clampedAvg = avg === null ? 0 : Math.max(0, Math.min(100, avg));

  const downloadICS = async () => {
    if (typeof window === "undefined") return;

    const dated = course.items.filter((i) => i.dueDate !== null);
    if (dated.length === 0) {
      alert("Add due dates to your items to export them to a calendar.");
      return;
    }

    try {
      const { createEventsAsync } = await import("ics");

      // All-day events on each item's due date.
      const events: EventAttributes[] = dated.map((item) => {
        const [y, m, d] = (item.dueDate as string).split("-").map(Number);
        const category = item.categoryId ? categoryNames.get(item.categoryId) : undefined;
        return {
          start: [y, m, d],
          duration: { days: 1 },
          title: `${course.code ? course.code + " - " : ""}${course.title}: ${item.name}`,
          description: category ? `Category: ${category}.` : `Weight: ${item.weight}%.`,
        };
      });

      const res = await createEventsAsync(events);

      if (res.error) {
        console.error(res.error);
        alert("Failed to generate calendar file.");
        return;
      }

      if (res.value) {
        const blob = new Blob([res.value], { type: "text/calendar;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${course.title || course.code || "course"}.ics`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }
    } catch (e) {
      console.error(e);
      alert("An error occurred while creating the calendar.");
    }
  };

  const deleteCourse = () => {
    if (typeof window !== "undefined" && window.confirm("Delete this course and all grades?")) {
      removeCourse(course.id);
      router.push("/");
    }
  };

  // Assemble all movable Windows windows for this course view
  const windowItems: WindowBoardItem[] = [
    {
      id: "meta",
      render: () => (
        <div className="win-window">
          <WinTitleBar suppressTopBar>
            <div className="flex items-center gap-2 min-w-0">
              <WinTitleDragGrip />
              <SlidersHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate font-mono text-xs sm:text-sm">
                {course.code ? `${course.code.toUpperCase()} — ` : ""}
                {course.title || "COURSE_PROPERTIES.EXE"}
              </span>
            </div>
            <WinDecorativeControls />
          </WinTitleBar>

          {/* Navigation & Course Actions Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-[var(--win-dark)] bg-[var(--win-face-alt)] px-4 py-2.5">
            <MetaTopBackButton />

            <div className="ml-auto flex flex-wrap items-center gap-2">
              {course.status === "in_progress" ? <ShareGradingDialog course={course} /> : null}
              <button type="button" onClick={downloadICS} className="win-btn">
                <CalendarPlus className="h-4 w-4" aria-hidden="true" />
                Create .ics
              </button>
              <button type="button" onClick={deleteCourse} className="win-btn win-btn-danger">
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                Delete course
              </button>
            </div>
          </div>

          {/* Course Metadata Form */}
          <div className="p-4 sm:p-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="block sm:col-span-2 lg:col-span-3">
                <span className="block text-xs font-black uppercase tracking-wider text-foreground">
                  Title
                </span>
                <DraftTextInput
                  value={course.title}
                  onValueChange={(title) => updateCourseMeta(course.id, { title })}
                  maxLength={255}
                  className="win-input mt-1 block w-full text-lg font-black"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-black uppercase tracking-wider text-foreground">
                  Status
                </span>
                <select
                  value={course.status}
                  onChange={(e) =>
                    updateCourseMeta(course.id, {
                      status: e.target.value as CourseStatus,
                    })
                  }
                  className="win-input mt-1 block w-full"
                >
                  <option value="in_progress">In progress</option>
                  <option value="planned">Planned</option>
                  <option value="completed">Completed</option>
                </select>
              </label>

              <label className="block sm:col-span-1 lg:col-span-1">
                <span className="block text-xs font-black uppercase tracking-wider text-foreground">
                  Code
                </span>
                <DraftTextInput
                  value={course.code}
                  onValueChange={(code) => updateCourseMeta(course.id, { code })}
                  maxLength={50}
                  className="win-input mt-1 block w-full font-mono"
                  placeholder="Optional (e.g. CSC384)"
                />
              </label>

              <div className="block sm:col-span-1 lg:col-span-1">
                <span className="block text-xs font-black uppercase tracking-wider text-foreground">
                  Term
                </span>
                <div className="mt-1">
                  <TermPicker
                    value={course.term}
                    onChange={(term) => updateCourseMeta(course.id, { term })}
                    ariaLabelPrefix="Course term"
                  />
                </div>
              </div>

              <div className="block sm:col-span-2 lg:col-span-1">
                <label
                  htmlFor="course-credit-hours"
                  className="block text-xs font-black uppercase tracking-wider text-foreground"
                >
                  Credit hours
                </label>
                <div className="mt-1">
                  <CreditHoursInput
                    id="course-credit-hours"
                    value={course.creditHours}
                    onChange={(next) => {
                      const n = parseFloat(next);
                      if (Number.isFinite(n)) {
                        updateCourseMeta(course.id, { creditHours: n });
                      }
                    }}
                  />
                </div>
              </div>

              <div className="flex items-end">
                <label className="win-panel flex w-full cursor-pointer items-center gap-2.5 px-3 py-2 text-xs font-bold uppercase text-foreground">
                  <input
                    type="checkbox"
                    checked={course.passFail}
                    onChange={(e) => updateCourseMeta(course.id, { passFail: e.target.checked })}
                    className="win-checkbox"
                  />
                  <span>Pass/fail (left out of GPA)</span>
                </label>
              </div>
            </div>
          </div>
        </div>
      ),
    },
  ];

  if (course.status === "completed") {
    windowItems.push({
      id: "final-grade",
      render: () => (
        <section className="win-window" aria-labelledby="final-grade-heading">
          <WinTitleBar>
            <div className="flex items-center gap-2">
              <WinTitleDragGrip />
              <Award className="h-4 w-4" aria-hidden="true" />
              <h2 id="final-grade-heading" className="font-mono text-xs sm:text-sm">
                FINAL_GRADE.DAT — COMPLETED COURSE
              </h2>
            </div>
            <WinDecorativeControls />
          </WinTitleBar>

          <div className="p-4 sm:p-6 space-y-5">
            <label className="block max-w-xs">
              <span className="block text-xs font-black uppercase tracking-wider text-foreground">
                Final percentage
              </span>
              <WinNumberInput
                min={0}
                max={100}
                step={0.01}
                buttonStep={1}
                value={course.finalPercent === null ? "" : course.finalPercent}
                onValueChange={(v) =>
                  updateCourseMeta(course.id, {
                    finalPercent: v === "" ? null : Number(v),
                  })
                }
                aria-label="Final percentage"
                className="mt-1 flex w-44"
                inputClassName="text-lg font-black"
              />
            </label>

            <div className="win-well p-5">
              <p className="font-mono text-2xl font-black text-foreground">
                Course grade:{" "}
                <span className="tabular-nums">
                  {displayPercent === null ? "—" : `${displayPercent.toFixed(2)}%`}
                </span>
                {displayPercent !== null ? (
                  <span className="ml-2 text-base font-bold text-muted-foreground">
                    ({percentToLetterGrade(displayPercent, grades)},{" "}
                    {percentToGpaPoints(displayPercent, grades).toFixed(2)} GPA points)
                  </span>
                ) : null}
              </p>

              <div className="mt-3 max-w-md win-progress-track" aria-hidden="true">
                <div className="win-progress-fill" style={{ width: `${clampedAvg}%` }} />
              </div>

              <p className="mt-3 text-sm text-muted-foreground">
                Completed courses use your final percentage for GPA. Switch to &quot;In
                progress&quot; to track assignments and tests instead.
              </p>
              {course.items.length > 0 ? (
                <p className="mt-1 text-sm text-muted-foreground">
                  Your {course.items.length} grade item{course.items.length === 1 ? " is" : "s are"}{" "}
                  kept and come back if you switch to &quot;In progress&quot;.
                </p>
              ) : null}
            </div>
          </div>
        </section>
      ),
    });
  } else {
    for (const category of course.grading.categories) {
      windowItems.push({
        id: `category:${category.id}`,
        render: () => (
          <CategorySection
            courseId={course.id}
            category={category}
            items={course.items.filter((i) => i.categoryId === category.id)}
            result={categoryResults.get(category.id)}
          />
        ),
      });
    }

    if (standaloneItems.length > 0 || course.grading.categories.length === 0) {
      windowItems.push({
        id: "standalone",
        render: () => (
          <div className="win-window">
            <WinTitleBar>
              <div className="flex items-center gap-2 min-w-0">
                <WinTitleDragGrip />
                <Table2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate font-mono text-xs sm:text-sm">
                  {course.grading.categories.length > 0
                    ? "STANDALONE_ITEMS.TBL — ITEMS WEIGHTED ON THEIR OWN"
                    : "GRADE_ITEMS.TBL"}
                </span>
              </div>
              <WinDecorativeControls />
            </WinTitleBar>
            <div className="p-4">
              <div className="win-well overflow-x-auto">
                <table className="win-table w-full min-w-[40rem] border-collapse text-sm">
                  <thead>
                    <tr className="border-b-2 border-[var(--win-dark)] bg-[var(--win-face-alt)] text-left text-xs font-black uppercase tracking-wider text-foreground">
                      <th className="px-3 py-2.5">Type</th>
                      <th className="px-3 py-2.5">Name</th>
                      <th className="px-3 py-2.5">Score</th>
                      <th className="px-3 py-2.5">Weight (%)</th>
                      <th className="px-3 py-2.5">Due</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="text-foreground">
                    {standaloneItems.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">
                          No items yet. Add a category (like Quizzes, 10%) or a single item (like a
                          Final exam, 40%).
                        </td>
                      </tr>
                    ) : (
                      standaloneItems.map((item) => (
                        <GradeItemRow key={item.id} courseId={course.id} item={item} standalone />
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ),
      });
    }

    windowItems.push({
      id: "summary",
      render: () => (
        <div className="win-window" aria-live="polite">
          <WinTitleBar>
            <div className="flex items-center gap-2">
              <WinTitleDragGrip />
              <Award className="h-4 w-4" aria-hidden="true" />
              <span className="font-mono text-xs sm:text-sm">GRADE_SUMMARY.SYS</span>
            </div>
            <WinDecorativeControls />
          </WinTitleBar>

          <div className="p-5 space-y-3">
            <div className="win-well p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <p className="font-mono text-xl sm:text-2xl font-black text-foreground">
                  Current grade:{" "}
                  <span className="tabular-nums">
                    {avg === null ? "—" : `${avg.toFixed(2)}%`}
                  </span>
                  {avg !== null ? (
                    <span className="ml-2 text-base font-bold text-muted-foreground">
                      ({percentToLetterGrade(avg, grades)},{" "}
                      {percentToGpaPoints(avg, grades).toFixed(2)} GPA points)
                    </span>
                  ) : null}
                </p>
                <span className="win-status-pane font-mono text-xs font-bold text-foreground">
                  TOTAL WEIGHT: {weightTotal.toFixed(2)}%
                </span>
              </div>

              <div className="mt-3 win-progress-track" aria-hidden="true">
                <div className="win-progress-fill" style={{ width: `${clampedAvg}%` }} />
              </div>

              <p className="mt-3 text-sm text-muted-foreground">
                Based on graded work only: {result.weightGraded.toFixed(2)}% of the course so far,{" "}
                {Math.max(0, result.weightRemaining).toFixed(2)}% still to come.
              </p>

              {ahead ? (
                <p className="mt-2 border-l-4 border-primary bg-[var(--win-face-alt)] px-3 py-2 text-sm text-foreground">
                  Keep this average on what&apos;s left and{" "}
                  <span className="font-black">{ahead.name}</span> will count instead:{" "}
                  <span className="font-mono font-bold tabular-nums">
                    {ahead.grade.toFixed(2)}%
                  </span>{" "}
                  rather than{" "}
                  <span className="font-mono font-bold tabular-nums">
                    {ahead.inUseGrade.toFixed(2)}%
                  </span>
                  .
                </p>
              ) : null}
            </div>

            {course.items.length > 0 && Math.abs(weightTotal - 100) > 0.01 ? (
              <div className="win-pill-warn flex items-center gap-2 px-3 py-2 text-sm font-bold" role="status">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Weights add up to {weightTotal.toFixed(2)}%, not 100%.</span>
              </div>
            ) : null}
            {result.failsCourse ? (
              <div className="win-pill-danger flex items-center gap-2 px-3 py-2 text-sm font-bold" role="alert">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>The final is below the minimum needed to pass the course.</span>
              </div>
            ) : null}
            {result.finalExam.status === "below_minimum" && !result.failsCourse ? (
              <div className="win-pill-danger flex items-center gap-2 px-3 py-2 text-sm font-bold" role="alert">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>The final is below its minimum, so the grade is capped.</span>
              </div>
            ) : null}
          </div>
        </div>
      ),
    });

    if (course.items.length > 0) {
      windowItems.push({
        id: "solver",
        render: () => <WhatDoINeed course={course} />,
      });
    }

    windowItems.push({
      id: "rules",
      render: () => <GradingSettings course={course} result={result} />,
    });
  }

  return (
    <main id="main-content" className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 space-y-5">
      {course.status === "in_progress" || course.status === "planned" ? (
        <div className="win-window-sm space-y-3 p-3.5">
          {course.status === "planned" ? (
            <div
              className="win-well flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs font-bold text-foreground"
              role="status"
            >
              <span>Planned course — excluded from GPA until started</span>
              <button
                type="button"
                onClick={() => updateCourseMeta(course.id, { status: "in_progress" })}
                className="win-btn win-btn-primary px-2.5 py-1 text-xs"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                Start course
              </button>
            </div>
          ) : null}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-base font-black uppercase tracking-wider text-foreground">
                Workspace Toolbar
              </h1>
              <p className="text-xs text-muted-foreground">
                Drag any window title bar (or use ▲ / ▼) to rearrange windows like sticky cards.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <SyllabusImportDialog
                courseId={course.id}
                existingItemCount={course.items.length}
              />
              <button
                type="button"
                onClick={() => addCategory(course.id)}
                title="A group of items sharing one weight, like Quizzes (10%)"
                className="win-btn"
              >
                <FolderPlus className="h-4 w-4" aria-hidden="true" />
                Add category
              </button>
              <button
                type="button"
                onClick={() => addGradeItem(course.id, "assignment")}
                title="An item with its own weight, like a Final exam (40%)"
                className="win-btn win-btn-primary"
              >
                <FilePlus2 className="h-4 w-4" aria-hidden="true" />
                Add single item
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <DraggableWindowBoard
        storageKey={`win-order:course:${course.id}:${course.status}`}
        items={windowItems}
        topBar={
          <div className="flex items-center border-b-2 border-[var(--win-dark)] bg-[var(--win-face-alt)] px-4 py-2">
            <Link href="/" className="win-btn">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Dashboard
            </Link>
          </div>
        }
      />
    </main>
  );
}
