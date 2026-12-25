"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { BookOpen, CheckCheck, CheckSquare, FolderOpen, Gauge, Layers, Search } from "lucide-react";
import type { Course } from "@/lib/types";
import { useCoursesStore } from "@/lib/store";
import { useGpaScaleStore } from "@/lib/gpa-store";
import { academicSummary } from "@/lib/grades";
import { isPercentageScale, maxGpaForScale } from "@/lib/gpa-scales";
import { compareTermsDesc, uniqueTerms } from "@/lib/terms";
import { ActionHub } from "./ActionHub";
import { AddCourseDialog } from "./AddCourseDialog";
import { CalendarSyncDialog } from "./CalendarSyncDialog";
import { CopyFromUrlHandler } from "./CopyFromUrlHandler";
import { ExcelControls } from "./ExcelControls";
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
  const completeTerm = useCoursesStore((s) => s.completeTerm);
  const scaleType = useGpaScaleStore((s) => s.scaleType);
  const grades = useGpaScaleStore((s) => s.grades);
  const priorRecord = useGpaScaleStore((s) => s.priorRecord);

  const [selectedTerm, setSelectedTerm] = useState<string>("all");
  const [groupMode, setGroupMode] = useState<"status" | "term">("status");

  const percentage = isPercentageScale(scaleType);
  const maxGpa = maxGpaForScale(scaleType, grades);

  const terms = useMemo(() => uniqueTerms(courses), [courses]);
  const hasUnassigned = useMemo(() => courses.some((c) => c.term === null), [courses]);

  const activeTerm =
    selectedTerm === "all" ||
    (selectedTerm === "unassigned" && hasUnassigned) ||
    terms.includes(selectedTerm)
      ? selectedTerm
      : "all";

  const filteredCourses = useMemo(() => {
    if (activeTerm === "all") return courses;
    if (activeTerm === "unassigned") return courses.filter((c) => c.term === null);
    return courses.filter((c) => c.term === activeTerm);
  }, [courses, activeTerm]);

  const overall = useMemo(
    () => academicSummary(courses, grades, { prior: priorRecord, scaleType }),
    [courses, grades, priorRecord, scaleType],
  );
  const scoped = useMemo(
    () => academicSummary(filteredCourses, grades, { scaleType }),
    [filteredCourses, grades, scaleType],
  );

  const { inProgress, planned, completed, colors } = useMemo(() => {
    const inProgress = filteredCourses.filter((c) => c.status === "in_progress");
    const planned = filteredCourses.filter((c) => c.status === "planned");
    const completed = filteredCourses.filter((c) => c.status === "completed");
    return { inProgress, planned, completed, colors: courseColors(courses) };
  }, [courses, filteredCourses]);

  const termGroups = useMemo(() => {
    const map = new Map<string | null, Course[]>();
    for (const c of filteredCourses) {
      const list = map.get(c.term) ?? [];
      list.push(c);
      map.set(c.term, list);
    }
    return [...map.entries()]
      .sort(([a], [b]) => compareTermsDesc(a, b))
      .map(([term, groupCourses]) => ({
        term,
        courses: groupCourses,
        gpa: academicSummary(groupCourses, grades, { scaleType }).gpa,
      }));
  }, [filteredCourses, grades, scaleType]);

  if (loadStatus === "loading") return <DashboardLoading />;
  if (loadStatus === "error") return <LoadError />;

  const hasAny = courses.length > 0;
  const displayGpa = activeTerm === "all" ? overall.cumulativeGpa : scoped.gpa;
  const formatScore = (val: number | null) =>
    val === null ? "—" : percentage ? `${val.toFixed(1)}%` : val.toFixed(2);
  const formatScoreWithMax = (val: number | null) =>
    val === null
      ? "—"
      : percentage
        ? `${val.toFixed(1)}%`
        : `${val.toFixed(2)} / ${maxGpa.toFixed(1)}`;
  const metricLabel = percentage ? "Avg" : "GPA";

  const handleCompleteTerm = () => {
    const targetTerm = activeTerm === "unassigned" ? null : activeTerm;
    const label = targetTerm ?? "Unassigned";
    if (
      window.confirm(
        `Mark all ${inProgress.length} in-progress course${inProgress.length === 1 ? "" : "s"} in ${label} as completed?`,
      )
    ) {
      completeTerm(targetTerm);
    }
  };

  const renderCards = (list: Course[]) => (
    <ul className="grid gap-4 sm:grid-cols-2">
      {list.map((course) => (
        <li key={course.id}>
          <CourseCard
            course={course}
            color={course.status === "in_progress" ? colors.get(course.id) : undefined}
          />
        </li>
      ))}
    </ul>
  );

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
                <GpaChart
                  courses={filteredCourses}
                  gpa={displayGpa}
                  maxGpa={maxGpa}
                  grades={grades}
                  scaleType={scaleType}
                />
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
                  <p className="mt-1 text-xs text-muted-foreground">
                    {planned.length > 0 ? `${planned.length} planned` : "Active courses"}
                  </p>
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
                    {activeTerm === "all" ? overall.cumulativeCredits : scoped.credits}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {activeTerm === "all" && priorRecord
                      ? `${overall.credits} + ${priorRecord.credits} prior`
                      : activeTerm === "all"
                        ? "Total credit hrs"
                        : "Term credit hrs"}
                  </p>
                </div>

                <div className="win-panel p-4">
                  <div className="flex items-center justify-between text-xs font-bold uppercase text-muted-foreground">
                    <span>
                      {activeTerm !== "all"
                        ? `Term ${metricLabel}`
                        : priorRecord
                          ? `Cumulative ${metricLabel}`
                          : metricLabel}
                    </span>
                    <Gauge className="h-4 w-4 text-primary" aria-hidden="true" />
                  </div>
                  <p className="mt-2 font-mono text-3xl font-black tabular-nums text-foreground">
                    {formatScore(displayGpa)}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {activeTerm !== "all"
                      ? `Cumulative: ${formatScore(overall.cumulativeGpa)}`
                      : priorRecord
                        ? `Includes ${priorRecord.credits} prior cr`
                        : percentage
                          ? "Weighted average"
                          : `Scale ${scaleType} (max ${maxGpa.toFixed(1)})`}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      ),
    },
    {
      id: "action-hub",
      render: () => <ActionHub toolbarExtra={<CalendarSyncDialog />} />,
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
                COURSES_EXPLORER.EXE — DIRECTORY ({filteredCourses.length})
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
                {filteredCourses.length}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ExcelControls />
              <Link href="/library" className="win-btn">
                <Search className="h-4 w-4" aria-hidden="true" />
                Library
              </Link>
              <AddCourseDialog />
            </div>
          </div>

          {hasAny ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[var(--win-shadow)] bg-[var(--win-face)] px-4 py-2">
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by term">
                <button
                  type="button"
                  aria-pressed={activeTerm === "all"}
                  onClick={() => setSelectedTerm("all")}
                  className={`win-btn px-2.5 py-1 text-xs ${
                    activeTerm === "all" ? "win-btn-primary" : ""
                  }`}
                >
                  All Terms
                </button>
                {terms.map((t) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={activeTerm === t}
                    onClick={() => setSelectedTerm(t)}
                    className={`win-btn px-2.5 py-1 font-mono text-xs ${
                      activeTerm === t ? "win-btn-primary" : ""
                    }`}
                  >
                    {t}
                  </button>
                ))}
                {hasUnassigned && terms.length > 0 ? (
                  <button
                    type="button"
                    aria-pressed={activeTerm === "unassigned"}
                    onClick={() => setSelectedTerm("unassigned")}
                    className={`win-btn px-2.5 py-1 text-xs ${
                      activeTerm === "unassigned" ? "win-btn-primary" : ""
                    }`}
                  >
                    Unassigned
                  </button>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {activeTerm !== "all" && inProgress.length > 0 ? (
                  <button
                    type="button"
                    onClick={handleCompleteTerm}
                    className="win-btn px-2.5 py-1 text-xs"
                  >
                    <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    Complete term
                  </button>
                ) : null}
                <div className="flex items-center gap-1" role="group" aria-label="Group courses">
                  <button
                    type="button"
                    aria-pressed={groupMode === "status"}
                    onClick={() => setGroupMode("status")}
                    className={`win-btn px-2.5 py-1 text-xs ${
                      groupMode === "status" ? "win-btn-accent" : ""
                    }`}
                  >
                    By Status
                  </button>
                  <button
                    type="button"
                    aria-pressed={groupMode === "term"}
                    onClick={() => setGroupMode("term")}
                    className={`win-btn px-2.5 py-1 text-xs ${
                      groupMode === "term" ? "win-btn-accent" : ""
                    }`}
                  >
                    By Term
                  </button>
                </div>
              </div>
            </div>
          ) : null}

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
            ) : groupMode === "term" ? (
              <div className="space-y-8">
                {termGroups.map((group) => (
                  <div key={group.term ?? "unassigned"}>
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                      <h3 className="text-xs font-black uppercase tracking-widest text-foreground">
                        {group.term ?? "Unassigned"}
                      </h3>
                      <span className="border border-[var(--win-dark)] bg-muted px-1.5 py-0.5 font-mono text-[11px] font-black text-foreground">
                        {group.courses.length}
                      </span>
                      {group.gpa !== null ? (
                        <span className="border border-[var(--win-dark)] bg-accent px-1.5 py-0.5 font-mono text-[11px] font-black text-accent-foreground">
                          {metricLabel}: {formatScore(group.gpa)}
                        </span>
                      ) : null}
                    </div>
                    {renderCards(group.courses)}
                  </div>
                ))}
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
                    renderCards(inProgress)
                  )}
                </div>

                {planned.length > 0 ? (
                  <div>
                    <div className="mb-3 flex items-center gap-2">
                      <h3 className="text-xs font-black uppercase tracking-widest text-foreground">
                        Planned
                      </h3>
                      <span className="border border-[var(--win-dark)] bg-muted px-1.5 py-0.5 font-mono text-[11px] font-black text-foreground">
                        {planned.length}
                      </span>
                    </div>
                    {renderCards(planned)}
                  </div>
                ) : null}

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
                    renderCards(completed)
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Classic Windows Status Bar */}
          <div className="win-statusbar">
            <div className="flex flex-wrap items-center gap-2">
              <span className="win-status-pane">READY</span>
              <span className="win-status-pane">OBJECTS: {filteredCourses.length}</span>
              <span className="win-status-pane">
                {metricLabel.toUpperCase()}: {formatScoreWithMax(displayGpa)}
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
      <Suspense fallback={null}>
        <CopyFromUrlHandler />
      </Suspense>
      <DraggableWindowBoard storageKey="win-order:dashboard" items={windowItems} />
    </main>
  );
}
