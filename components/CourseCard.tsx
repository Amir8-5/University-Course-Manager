import Link from "next/link";
import type { Course } from "@/lib/types";
import { getCourseGradePercent, percentToLetterGrade } from "@/lib/grades";
import { useGpaScaleStore } from "@/lib/gpa-store";
import { Trash2 } from "lucide-react";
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
  const avgLabel =
    avg === null
      ? "—"
      : `${avg.toFixed(2)}% (${percentToLetterGrade(avg, grades)})`;
  const removeCourse = useCoursesStore((s) => s.removeCourse);
  const dotColor =
    course.status === "completed" ? COMPLETED_COLOR : color ?? "#2563eb";

  const handleDelete = () => {
    if (window.confirm(`Delete ${course.title} and all its grades?`)) {
      removeCourse(course.id);
    }
  };

  // The link's ::after covers the whole card, so the card stays clickable
  // without nesting the delete button inside the link.
  return (
    <div className="group relative flex min-h-[9rem] flex-col justify-between border-[3px] border-border bg-card p-6 text-card-foreground shadow-[4px_4px_0px_0px_var(--foreground)] transition-all hover:-translate-y-1 hover:-translate-x-1 hover:shadow-[8px_8px_0px_0px_var(--foreground)] hover:bg-accent focus-within:shadow-[8px_8px_0px_0px_var(--foreground)]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2 pr-4">
          <div
            className="mt-1.5 h-3 w-3 shrink-0 rounded-full"
            style={{ backgroundColor: dotColor }}
            aria-hidden="true"
          />
          <div>
            <h2 className="font-semibold text-foreground">
              <Link
                href={`/course/${course.id}`}
                className="outline-none after:absolute after:inset-0 after:content-['']"
              >
                {course.title}
              </Link>
            </h2>
            {/* Always render this line so cards without a code keep the same height */}
            <p className="text-sm text-muted-foreground min-h-[1.25rem]">
              {course.code || ""}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {course.status === "completed" ? "Completed" : "In progress"}
            </p>
          </div>
        </div>
        <div className="text-right text-sm">
          <p className="text-muted-foreground">
            {course.status === "completed" ? "Final" : "Average"}
          </p>
          <p className="font-medium tabular-nums text-foreground">{avgLabel}</p>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {course.creditHours} credit{course.creditHours === 1 ? "" : "s"}
        </p>
        <button
          type="button"
          onClick={handleDelete}
          className="relative z-10 -mb-2 -mr-2 border-[3px] border-transparent p-2 font-black uppercase text-foreground opacity-0 transition-all hover:border-foreground hover:bg-destructive hover:text-destructive-foreground hover:shadow-[2px_2px_0px_0px_var(--foreground)] focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
          aria-label={`Delete ${course.title}`}
        >
          <Trash2 className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
}
