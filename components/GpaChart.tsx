"use client";

import { useMemo, useState } from "react";
import type { Course } from "@/lib/types";
import { isPercentageScale, type GpaScaleType, type GradeRow } from "@/lib/gpa-scales";
import { getCourseGradePercent, percentToGpaPoints } from "@/lib/grades";
import { courseColors } from "@/lib/course-colors";

type Props = {
  courses: Course[];
  gpa: number | null;
  maxGpa?: number;
  grades?: GradeRow[];
  scaleType?: GpaScaleType;
};

export function GpaChart({ courses, gpa, maxGpa = 4.0, grades, scaleType }: Props) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const percentage = scaleType ? isPercentageScale(scaleType) : false;

  const contributions = useMemo(() => {
    const validCourses = courses.filter(
      (c) => c.creditHours > 0 && !c.passFail && getCourseGradePercent(c) !== null,
    );

    if (validCourses.length === 0) {
      return [] as Array<{
        id: string;
        label: string;
        contribution: number;
        chartColor: string;
      }>;
    }

    const totalCredits = validCourses.reduce((s, c) => s + c.creditHours, 0);
    // Colors come from the full course list so they match the dashboard cards.
    const colors = courseColors(courses);

    return validCourses.map((c) => {
      const avg = getCourseGradePercent(c) as number;
      const value = percentage ? avg : percentToGpaPoints(avg, grades);
      const contribution = (value * c.creditHours) / totalCredits;
      const chartColor = colors.get(c.id)!;
      const label =
        c.status === "completed" ? `${c.title} (completed)` : c.title;
      return {
        id: c.id,
        label,
        contribution,
        chartColor,
      };
    });
  }, [courses, grades, percentage]);

  if (contributions.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-4 text-center">
        <div className="flex h-44 w-44 flex-col items-center justify-center rounded-full border-8 border-muted bg-[var(--win-face-alt)] p-4">
          <span className="font-mono text-xs font-bold uppercase text-muted-foreground">
            Add grades to see chart
          </span>
        </div>
      </div>
    );
  }

  const size = 204;
  const strokeWidth = 26;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  // Each segment starts where the previous one ended.
  const segments: Array<(typeof contributions)[number] & { dashLength: number; offset: number }> = [];
  for (const c of contributions) {
    const prev = segments[segments.length - 1];
    segments.push({
      ...c,
      dashLength: (c.contribution / maxGpa) * circumference,
      offset: prev ? prev.offset + prev.dashLength : 0,
    });
  }

  const activeItem = contributions.find((c) => c.id === activeId) ?? null;

  return (
    <div className="flex w-full flex-col items-center gap-5 sm:flex-row sm:items-center sm:justify-center">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90"
          role="img"
          aria-label={
            percentage
              ? `Average ${(gpa ?? 0).toFixed(1)}% across ${contributions.length} courses`
              : `Cumulative GPA ${(gpa ?? 0).toFixed(2)} out of ${maxGpa.toFixed(1)} across ${contributions.length} courses`
          }
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="var(--muted)"
            strokeWidth={strokeWidth}
          />

          {segments.map(({ dashLength, offset, ...c }) => {
            const dashGap = circumference - dashLength;
            const isActive = activeId === c.id;

            return (
              <circle
                key={c.id}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={c.chartColor}
                strokeWidth={isActive ? strokeWidth + 4 : strokeWidth}
                strokeDasharray={`${dashLength} ${dashGap}`}
                strokeDashoffset={-offset}
                tabIndex={0}
                role="button"
                aria-label={
                  percentage
                    ? `${c.label}: contributes ${c.contribution.toFixed(1)}%`
                    : `${c.label}: contributes ${c.contribution.toFixed(2)} GPA points`
                }
                className="cursor-pointer transition-all duration-200 ease-out outline-none focus-visible:stroke-[32px]"
                onMouseEnter={() => setActiveId(c.id)}
                onMouseLeave={() => setActiveId(null)}
                onFocus={() => setActiveId(c.id)}
                onBlur={() => setActiveId(null)}
                style={{
                  opacity: activeId && !isActive ? 0.3 : 1,
                }}
              />
            );
          })}
        </svg>

        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-5">
          {activeItem ? (
            <div className="border-2 border-[var(--win-dark)] bg-[var(--win-face)] px-2.5 py-1.5 shadow-[3px_3px_0_0_var(--win-drop)]">
              <p className="max-w-[9rem] truncate text-xs font-black uppercase text-foreground">
                {activeItem.label}
              </p>
              <p className="font-mono text-xs font-bold tabular-nums text-primary">
                {percentage
                  ? `+${activeItem.contribution.toFixed(1)}%`
                  : `+${activeItem.contribution.toFixed(2)} GPA`}
              </p>
            </div>
          ) : (
            <>
              <span className="font-mono text-4xl font-black tabular-nums text-foreground">
                {percentage
                  ? `${(gpa ?? 0).toFixed(1)}%`
                  : (gpa ?? 0).toFixed(2)}
              </span>
              <span className="mt-0.5 font-mono text-[11px] font-extrabold uppercase tracking-widest text-muted-foreground">
                {percentage ? "AVG / 100%" : `GPA / ${maxGpa.toFixed(1)}`}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Accessible interactive breakdown legend */}
      <ul
        className="w-full max-w-[14rem] space-y-1.5 text-xs"
        aria-label="Course GPA contributions"
      >
        {contributions.map((c) => {
          const isActive = activeId === c.id;
          return (
            <li key={c.id}>
              <button
                type="button"
                onMouseEnter={() => setActiveId(c.id)}
                onMouseLeave={() => setActiveId(null)}
                onFocus={() => setActiveId(c.id)}
                onBlur={() => setActiveId(null)}
                className={`flex w-full items-center justify-between gap-2 border px-2 py-1 text-left transition-colors cursor-pointer ${
                  isActive
                    ? "border-[var(--win-dark)] bg-accent text-accent-foreground"
                    : "border-transparent hover:border-[var(--win-dark)] hover:bg-[var(--win-face-alt)] text-foreground"
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span
                    className="h-3 w-3 shrink-0 border border-[var(--win-dark)]"
                    style={{ backgroundColor: c.chartColor }}
                    aria-hidden="true"
                  />
                  <span className="truncate font-bold">{c.label}</span>
                </span>
                <span className="font-mono font-bold tabular-nums shrink-0">
                  {percentage
                    ? `+${c.contribution.toFixed(1)}%`
                    : `+${c.contribution.toFixed(2)}`}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
