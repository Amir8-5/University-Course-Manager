"use client";

import { useMemo } from "react";
import { BookOpen, CheckSquare, FolderOpen, Gauge, Layers } from "lucide-react";
import { useCoursesStore } from "@/lib/store";
import { useGpaScaleStore } from "@/lib/gpa-store";
import { gpaFromCourses } from "@/lib/grades";
import { MAX_GPA } from "@/lib/gpa-scales";
import { AddCourseDialog } from "./AddCourseDialog";
import { CourseCard } from "./CourseCard";
import { GpaChart } from "./GpaChart";
import { GpaScaleManager } from "./GpaScaleManager";
import { LoadError } from "./LoadError";
import { WinDecorativeControls } from "./WinChrome";
import {
  DraggableWindowBoard,
  WinTitleBar,
  WinTitleDragGrip,
  type WindowBoardItem,
} from "./DraggableWindowBoard";
import DashboardLoading from "@/app/loading";
import { courseColors } from "@/lib/course-colors";

export function Dashboard() {
  const courses = useCoursesStore((s) => s.courses);
  const loadStatus = useCoursesStore((s) => s.loadStatus);
  const scaleType = useGpaScaleStore((s) => s.scaleType);
  const grades = useGpaScaleStore((s) => s.grades);
  const gpa = gpaFromCourses(courses, grades);
  const maxGpa = MAX_GPA[scaleType];

  const { inProgress, completed, colors, totalCredits } = useMemo(() => {
    const inProgress = courses.filter((c) => c.status === "in_progress");
    const completed = courses.filter((c) => c.status === "completed");
    const totalCredits = courses.reduce((sum, c) => sum + c.creditHours, 0);
    return { inProgress, completed, colors: courseColors(courses), totalCredits };
  }, [courses]);

  if (loadStatus === "loading") return <DashboardLoading />;
  if (loadStatus === "error") return <LoadError />;

  const hasAny = courses.length > 0;

  const windowItems: WindowBoardItem[] = [
    {
      id: "gpa-monitor",
      render: () => (
        <section className="win-window" aria-labelledby="gpa-monitor-heading">
          <WinTitleBar>
            <div className="flex items-center gap-2 min-w-0">
              <WinTitleDragGrip />
              <Gauge className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate font-mono text-xs sm:text-sm">
                GPA_MONITOR.EXE — TELEMETRY &amp; OVERVIEW
              </span>
            </div>
            <WinDecorativeControls />
          </WinTitleBar>

          <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-[var(--win-dark)] bg-[var(--win-face-alt)] px-4 py-2.5">
            <div>
              <h1
                id="gpa-monitor-heading"
                className="text-lg font-black uppercase tracking-tight text-foreground sm:text-xl"
              >
                Academic Dashboard
              </h1>
              <p className="text-xs font-medium text-muted-foreground">
                Drag window title bars (or use ▲ / ▼) to reorder panels.
              </p>
            </div>
            <GpaScaleManager />
          </div>

          <div className="p-4 sm:p-5">
            <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]">
              <div className="win-well p-5 flex items-center justify-center">
                <GpaChart courses={courses} gpa={gpa} maxGpa={maxGpa} grades={grades} />
              </div>

              <div className="grid grid-cols-2 gap-3 content-start">
                <div className="win-panel p-4">
                  <div className="flex items-center justify-between text-xs font-bold uppercase text-muted-foreground">
                    <span>In Progress</span>
                    <BookOpen className="h-4 w-4 text-primary" aria-hidden="true" />
                  </div>
                  <p className="mt-2 font-mono text-3xl font-black tabular-nums text-foreground">
                    {inProgress.length}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">Active courses</p>
                </div>

                <div className="win-panel p-4">
                  <div className="flex items-center justify-between text-xs font-bold uppercase text-muted-foreground">
                    <span>Completed</span>
                    <CheckSquare className="h-4 w-4 text-secondary" aria-hidden="true" />
                  </div>
                  <p className="mt-2 font-mono text-3xl font-black tabular-nums text-foreground">
                    {completed.length}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">Finalized</p>
                </div>

                <div className="win-panel p-4">
                  <div className="flex items-center justify-between text-xs font-bold uppercase text-muted-foreground">
                    <span>Credits</span>
                    <Layers className="h-4 w-4 text-primary" aria-hidden="true" />
                  </div>
                  <p className="mt-2 font-mono text-3xl font-black tabular-nums text-foreground">
                    {totalCredits}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">Total credit hrs</p>
                </div>

                <div className="win-panel p-4">
                  <div className="flex items-center justify-between text-xs font-bold uppercase text-muted-foreground">
                    <span>Scale</span>
                    <Gauge className="h-4 w-4 text-primary" aria-hidden="true" />
                  </div>
                  <p className="mt-2 font-mono text-3xl font-black tabular-nums text-foreground">
                    {scaleType}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">Max {maxGpa.toFixed(1)} GPA</p>
                </div>
              </div>
            </div>
          </div>
        </section>
      ),
    },
    {
      id: "courses-explorer",
      render: () => (
        <section className="win-window" aria-labelledby="courses-heading">
          <WinTitleBar>
            <div className="flex items-center gap-2 min-w-0">
              <WinTitleDragGrip />
              <FolderOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate font-mono text-xs sm:text-sm">
                COURSES_EXPLORER.EXE — DIRECTORY ({courses.length})
              </span>
            </div>
            <WinDecorativeControls />
          </WinTitleBar>

          <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-[var(--win-dark)] bg-[var(--win-face-alt)] px-4 py-2.5">
            <div className="flex items-center gap-2">
              <h2
                id="courses-heading"
                className="text-sm font-black uppercase tracking-widest text-foreground"
              >
                Courses
              </h2>
              <span className="win-status-pane font-mono text-xs font-bold text-foreground">
                {courses.length}
              </span>
            </div>
            <AddCourseDialog />
          </div>

          <div className="p-4 sm:p-6">
            {!hasAny ? (
              <div className="win-well px-6 py-12 text-center">
                <p className="text-base font-black uppercase text-foreground">
                  No courses yet. Add one to get started.
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Click &ldquo;Add course&rdquo; above to create your first course folder.
                </p>
              </div>
            ) : (
              <div className="space-y-8">
                <div>
                  <div className="mb-3 flex items-center gap-2">
                    <h3 className="text-xs font-black uppercase tracking-widest text-foreground">
                      In progress
                    </h3>
                    <span className="border border-[var(--win-dark)] bg-accent px-1.5 py-0.5 font-mono text-[11px] font-black text-accent-foreground">
                      {inProgress.length}
                    </span>
                  </div>
                  {inProgress.length === 0 ? (
                    <p className="win-well px-4 py-8 text-center text-sm font-bold uppercase text-muted-foreground">
                      No in-progress courses.
                    </p>
                  ) : (
                    <ul className="grid gap-4 sm:grid-cols-2">
                      {inProgress.map((course) => (
                        <li key={course.id}>
                          <CourseCard course={course} color={colors.get(course.id)} />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div>
                  <div className="mb-3 flex items-center gap-2">
                    <h3 className="text-xs font-black uppercase tracking-widest text-foreground">
                      Completed
                    </h3>
                    <span className="border border-[var(--win-dark)] bg-muted px-1.5 py-0.5 font-mono text-[11px] font-black text-foreground">
                      {completed.length}
                    </span>
                  </div>
                  {completed.length === 0 ? (
                    <p className="win-well px-4 py-8 text-center text-sm font-bold uppercase text-muted-foreground">
                      No completed courses.
                    </p>
                  ) : (
                    <ul className="grid gap-4 sm:grid-cols-2">
                      {completed.map((course) => (
                        <li key={course.id}>
                          <CourseCard course={course} />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Classic Windows Status Bar */}
          <div className="win-statusbar">
            <div className="flex flex-wrap items-center gap-2">
              <span className="win-status-pane">READY</span>
              <span className="win-status-pane">OBJECTS: {courses.length}</span>
              <span className="win-status-pane">
                GPA: {gpa === null ? "—" : `${gpa.toFixed(2)} / ${maxGpa.toFixed(1)}`}
              </span>
            </div>
            <span className="win-status-pane">SCALE {scaleType}</span>
          </div>
        </section>
      ),
    },
  ];

  return (
    <main id="main-content" className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6">
      <DraggableWindowBoard storageKey="win-order:dashboard" items={windowItems} />
    </main>
  );
}
