"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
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
import { LoadError } from "./LoadError";
import CourseLoading from "@/app/course/[id]/loading";
import type { EventAttributes } from "ics";

type Props = { courseId: string };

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
      <main className="mx-auto max-w-4xl flex-1 px-4 py-16 text-center sm:px-6">
        <h1 className="text-3xl font-black uppercase text-foreground">Course not found</h1>
        <Link
          href="/"
          className="mt-4 inline-block text-primary underline-offset-4 hover:underline"
        >
          Back to dashboard
        </Link>
      </main>
    );
  }

  const displayPercent = getCourseGradePercent(course);
  const result = gradeCourseModel(course);
  const avg = course.status === "in_progress" ? result.grade : displayPercent;
  const ahead = course.status === "in_progress" ? schemeAheadModel(course) : null;
  const standaloneItems = course.items.filter((i) => isStandalone(i, course.grading));
  const categoryResults = new Map(result.scheme.categories.map((r) => [r.categoryId, r]));
  const categoryNames = new Map(course.grading.categories.map((c) => [c.id, c.name]));
  const weightTotal = result.scheme.totalWeight;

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

      const result = await createEventsAsync(events);

      if (result.error) {
        console.error(result.error);
        alert("Failed to generate calendar file.");
        return;
      }

      if (result.value) {
        const blob = new Blob([result.value], { type: "text/calendar;charset=utf-8" });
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

  return (
    <main className="mx-auto max-w-4xl flex-1 px-4 py-8 sm:px-6">
      <Link href="/" className="text-sm font-medium text-primary hover:underline">
        ← Dashboard
      </Link>

      <div className="mt-6 mb-8 flex flex-col gap-6 border-[3px] border-foreground bg-card p-8 shadow-[8px_8px_0_0_var(--foreground)] sm:flex-row sm:items-start sm:justify-between">
        <div className="flex-1 space-y-4">
          <label className="block text-base font-bold text-foreground uppercase">
            Status
            <select
              value={course.status}
              onChange={(e) =>
                updateCourseMeta(course.id, {
                  status: e.target.value as "completed" | "in_progress",
                })
              }
              className="mt-1 block w-full max-w-xs border-[3px] border-foreground bg-background px-3 py-2 font-bold text-foreground outline-none focus:border-primary focus:shadow-[4px_4px_0_0_var(--primary)]"
            >
              <option value="in_progress">In progress</option>
              <option value="completed">Completed</option>
            </select>
          </label>
          <label className="block text-base font-bold text-foreground uppercase">
            Title
            <input
              value={course.title}
              onChange={(e) => updateCourseMeta(course.id, { title: e.target.value })}
              className="mt-1 block w-full max-w-xl border-[3px] border-foreground bg-background px-3 py-2 text-2xl font-black text-foreground outline-none focus:border-primary focus:shadow-[4px_4px_0_0_var(--primary)]"
            />
          </label>
          <div className="grid grid-cols-2 gap-6 mt-2">
            <label className="block text-base font-bold text-foreground uppercase">
              Code
              <input
                value={course.code}
                onChange={(e) => updateCourseMeta(course.id, { code: e.target.value })}
                className="mt-1 block w-full border-[3px] border-foreground bg-background px-3 py-2 font-bold text-foreground outline-none focus:border-primary focus:shadow-[4px_4px_0_0_var(--primary)]"
                placeholder="Optional"
              />
            </label>
            <label className="block text-base font-bold text-foreground uppercase">
              Credit hours
              <select
                value={course.creditHours}
                onChange={(e) => {
                  const n = parseFloat(e.target.value);
                  updateCourseMeta(course.id, {
                    creditHours: Number.isFinite(n) ? n : 0,
                  });
                }}
                className="mt-1 block w-full border-[3px] border-foreground bg-background px-3 py-2 font-bold tabular-nums text-foreground outline-none focus:border-primary focus:shadow-[4px_4px_0_0_var(--primary)]"
              >
                <option value="0.5">0.5</option>
                <option value="1">1</option>
              </select>
            </label>
          </div>
          <label className="flex items-center gap-2 text-base font-bold text-foreground uppercase">
            <input
              type="checkbox"
              checked={course.passFail}
              onChange={(e) => updateCourseMeta(course.id, { passFail: e.target.checked })}
              className="h-5 w-5 accent-primary"
            />
            Pass/fail (left out of GPA)
          </label>
        </div>
        <div className="shrink-0 flex flex-col gap-3 items-stretch sm:items-end">
          <button
            type="button"
            onClick={downloadICS}
            className="border-[3px] border-foreground px-5 py-3 text-base font-black uppercase text-foreground transition-all hover:-translate-x-1 hover:-translate-y-1 hover:bg-green-400 hover:shadow-[4px_4px_0_0_var(--foreground)]"
          >
            Create .ics
          </button>
          <button
            type="button"
            onClick={deleteCourse}
            className="border-[3px] border-foreground px-5 py-3 text-base font-black uppercase text-destructive transition-all hover:-translate-x-1 hover:-translate-y-1 hover:bg-destructive hover:text-destructive-foreground hover:shadow-[4px_4px_0_0_var(--foreground)]"
          >
            Delete course
          </button>
        </div>
      </div>

      {course.status === "completed" ? (
        <section className="mt-8">
          <h2 className="mb-4 inline-block text-2xl font-black uppercase tracking-widest text-foreground border-b-4 border-primary pb-1">
            Final grade
          </h2>
          <label className="block max-w-xs text-base font-bold text-foreground">
            Final percentage
            <input
              type="number"
              min={0}
              max={100}
              step={0.01}
              value={course.finalPercent === null ? "" : course.finalPercent}
              onChange={(e) => {
                const v = e.target.value;
                updateCourseMeta(course.id, {
                  finalPercent: v === "" ? null : Number(v),
                });
              }}
              className="mt-1 w-full border-[3px] border-foreground bg-background px-3 py-2 font-bold tabular-nums text-foreground outline-none focus:border-primary focus:shadow-[4px_4px_0_0_var(--primary)]"
            />
          </label>
          <div className="mt-6 border-[3px] border-foreground bg-muted p-6 text-base shadow-[8px_8px_0_0_var(--foreground)]">
            <p className="font-black text-2xl text-foreground">
              Course grade:{" "}
              <span className="tabular-nums">
                {displayPercent === null ? "—" : `${displayPercent.toFixed(2)}%`}
              </span>
              {displayPercent !== null ? (
                <span className="ml-2 font-normal text-muted-foreground">
                  ({percentToLetterGrade(displayPercent, grades)},{" "}
                  {percentToGpaPoints(displayPercent, grades).toFixed(2)} GPA points)
                </span>
              ) : null}
            </p>
            <p className="mt-2 text-muted-foreground">
              Completed courses use your final percentage for GPA. Switch to &quot;In
              progress&quot; to track assignments and tests instead.
            </p>
            {course.items.length > 0 ? (
              <p className="mt-1 text-muted-foreground">
                Your {course.items.length} grade item{course.items.length === 1 ? " is" : "s are"}{" "}
                kept and come back if you switch to &quot;In progress&quot;.
              </p>
            ) : null}
          </div>
        </section>
      ) : (
        <section className="mt-8">
          <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-2xl font-black uppercase tracking-widest text-foreground inline-block border-b-4 border-primary pb-1">
              Grading
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <SyllabusImportDialog
                courseId={course.id}
                existingItemCount={course.items.length}
              />
              <button
                type="button"
                onClick={() => addCategory(course.id)}
                title="A group of items sharing one weight, like Quizzes (10%)"
                className="border-[3px] border-foreground bg-card px-4 py-2 text-sm font-black uppercase text-foreground hover:bg-accent hover:shadow-[4px_4px_0_0_var(--foreground)] transition-all hover:-translate-x-1 hover:-translate-y-1"
              >
                Add category
              </button>
              <button
                type="button"
                onClick={() => addGradeItem(course.id, "assignment")}
                title="An item with its own weight, like a Final exam (40%)"
                className="border-[3px] border-foreground bg-card px-4 py-2 text-sm font-black uppercase text-foreground hover:bg-accent hover:shadow-[4px_4px_0_0_var(--foreground)] transition-all hover:-translate-x-1 hover:-translate-y-1"
              >
                Add single item
              </button>
            </div>
          </div>

          <div className="space-y-8">
            {course.grading.categories.map((category) => (
              <CategorySection
                key={category.id}
                courseId={course.id}
                category={category}
                items={course.items.filter((i) => i.categoryId === category.id)}
                result={categoryResults.get(category.id)}
              />
            ))}

            {standaloneItems.length > 0 || course.grading.categories.length === 0 ? (
              <div className="overflow-x-auto border-[3px] border-foreground bg-card shadow-[8px_8px_0_0_var(--foreground)] p-4">
                {course.grading.categories.length > 0 ? (
                  <h3 className="mb-2 text-lg font-black uppercase text-foreground">
                    Items weighted on their own
                  </h3>
                ) : null}
                <table className="w-full min-w-[40rem] border-collapse text-base font-bold mt-2">
                  <thead>
                    <tr className="border-b border-border bg-muted/50 text-left text-muted-foreground">
                      <th className="px-3 py-3 font-medium">Type</th>
                      <th className="px-3 py-3 font-medium">Name</th>
                      <th className="px-3 py-3 font-medium">Score</th>
                      <th className="px-3 py-3 font-medium">Weight (%)</th>
                      <th className="px-3 py-3 font-medium">Due</th>
                      <th className="px-3 py-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="text-foreground">
                    {standaloneItems.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-3 py-8 text-center text-muted-foreground">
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
            ) : null}
          </div>

          <div className="mt-8 border-[3px] border-foreground bg-muted p-6 text-base shadow-[8px_8px_0_0_var(--foreground)]">
            <p className="font-black text-2xl text-foreground">
              Current grade:{" "}
              <span className="tabular-nums">
                {avg === null ? "—" : `${avg.toFixed(2)}%`}
              </span>
              {avg !== null ? (
                <span className="ml-2 font-normal text-muted-foreground">
                  ({percentToLetterGrade(avg, grades)}, {percentToGpaPoints(avg, grades).toFixed(2)} GPA points)
                </span>
              ) : null}
            </p>
            <p className="mt-2 text-muted-foreground">
              Based on graded work only: {result.weightGraded.toFixed(2)}% of the course so far,{" "}
              {Math.max(0, result.weightRemaining).toFixed(2)}% still to come.
            </p>
            {ahead ? (
              <p className="mt-1 text-muted-foreground">
                Keep this average on what&apos;s left and{" "}
                <span className="font-bold text-foreground">{ahead.name}</span> will count instead:{" "}
                <span className="tabular-nums">{ahead.grade.toFixed(2)}%</span> rather than{" "}
                <span className="tabular-nums">{ahead.inUseGrade.toFixed(2)}%</span>.
              </p>
            ) : null}
            {course.items.length > 0 && Math.abs(weightTotal - 100) > 0.01 ? (
              <p className="mt-1 font-bold text-destructive">
                Weights add up to {weightTotal.toFixed(2)}%, not 100%.
              </p>
            ) : null}
            {result.failsCourse ? (
              <p className="mt-1 font-bold text-destructive">
                The final is below the minimum needed to pass the course.
              </p>
            ) : null}
            {result.finalExam.status === "below_minimum" && !result.failsCourse ? (
              <p className="mt-1 font-bold text-destructive">
                The final is below its minimum, so the grade is capped.
              </p>
            ) : null}
          </div>

          <WhatDoINeed course={course} />
          <GradingSettings course={course} result={result} />
        </section>
      )}
    </main>
  );
}
