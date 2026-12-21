import Link from "next/link";
import type { Course } from "@/lib/types";
import { getCourseGradePercent, percentToLetterGrade } from "@/lib/grades";
import { useGpaScaleStore } from "@/lib/gpa-store";
import { Trash2, ArrowUpRight } from "lucide-react";
import { useCoursesStore } from "@/lib/store";
import { COMPLETED_COLOR } from "@/lib/course-colors";

export function CourseCard({
  course,
  color,
}: {
  course: Course;
  /** Accent for in-progress courses only; completed uses gray */
  color?: string;
}) {
  const avg = getCourseGradePercent(course);
  const grades = useGpaScaleStore((s) => s.grades);
  const letter = avg === null ? null : percentToLetterGrade(avg, grades);
  const avgLabel = avg === null ? "—" : `${avg.toFixed(2)}%`;
  const removeCourse = useCoursesStore((s) => s.removeCourse);
  const stripColor =
    course.status === "completed" || course.status === "planned"
      ? COMPLETED_COLOR
      : color ?? "#000080";
  const clampedPct = avg === null ? 0 : Math.max(0, Math.min(100, avg));
  const codeFallback =
    course.status === "completed"
      ? "ARCHIVE"
      : course.status === "planned"
        ? "PLANNED"
        : "ACTIVE";
  const statusLabel =
    course.status === "completed"
      ? "Completed"
      : course.status === "planned"
        ? "Planned"
        : "In progress";
  const gradeHeader =
    course.status === "completed"
      ? "Final"
      : course.status === "planned"
        ? "Planned"
        : "Average";

  const handleDelete = () => {
    if (window.confirm(`Delete ${course.title} and all its grades?`)) {
      removeCourse(course.id);
    }
  };

  // The link's ::after covers the whole card, so the card stays clickable
  // without nesting the delete button inside the link.
  return (
    <article className="group win-window-sm relative flex h-full flex-col justify-between transition-transform duration-100 hover:-translate-x-0.5 hover:-translate-y-0.5 focus-within:outline-3 focus-within:outline-[var(--ring)] focus-within:outline-offset-2">
      {/* Mini Windows Title Strip */}
      <div
        className="flex items-center justify-between gap-2 border-b-2 border-[var(--win-dark)] px-3 py-1.5"
        style={{ backgroundColor: stripColor }}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate bg-[var(--win-well)] px-1.5 py-0.5 font-mono text-[11px] font-extrabold uppercase text-foreground border border-[var(--win-dark)]">
            {course.code || codeFallback}
          </span>
          {course.term ? (
            <span className="shrink-0 bg-[var(--win-well)] px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-muted-foreground border border-[var(--win-dark)]">
              {course.term}
            </span>
          ) : null}
        </div>
        <span className="shrink-0 bg-[var(--win-well)] px-1.5 py-0.5 font-mono text-[11px] font-extrabold uppercase text-foreground border border-[var(--win-dark)]">
          {course.creditHours} CR
        </span>
      </div>

      {/* Card Body */}
      <div className="flex flex-1 flex-col justify-between p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-black leading-snug text-foreground group-hover:underline">
              <Link
                href={`/course/${course.id}`}
                className="outline-none after:absolute after:inset-0 after:content-['']"
              >
                {course.title}
              </Link>
            </h3>
            <p className="mt-1 text-xs font-semibold text-muted-foreground">
              {statusLabel}
              {course.passFail ? " · Pass/Fail" : ""}
            </p>
          </div>

          <div className="shrink-0 text-right">
            <p className="font-mono text-[11px] font-bold uppercase text-muted-foreground">
              {gradeHeader}
            </p>
            <div className="mt-0.5 flex items-baseline justify-end gap-1.5">
              <span className="font-mono text-lg font-black tabular-nums text-foreground">
                {avgLabel}
              </span>
              {letter ? (
                <span className="border border-[var(--win-dark)] bg-accent px-1.5 py-0.5 font-mono text-xs font-black text-accent-foreground">
                  {letter}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        {/* Segmented Win95 Grade Meter */}
        <div className="mt-4">
          <div className="win-progress-track" aria-hidden="true">
            <div
              className="win-progress-fill"
              style={{
                width: `${clampedPct}%`,
                ["--bar-color" as string]: stripColor,
              }}
            />
          </div>
        </div>

        {/* Card Footer */}
        <div className="mt-3 flex items-center justify-between gap-2 pt-2 border-t border-[var(--win-shadow)]">
          <span className="inline-flex items-center gap-1 font-mono text-xs font-bold uppercase text-primary">
            Open folder
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <button
            type="button"
            onClick={handleDelete}
            className="win-btn win-btn-danger win-btn-icon relative z-10"
            aria-label={`Delete ${course.title}`}
            title={`Delete ${course.title}`}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </article>
  );
}
