"use client";

import { useMemo, useState } from "react";
import { Calculator } from "lucide-react";
import { useGpaScaleStore } from "@/lib/gpa-store";
import { toGradingCourse } from "@/lib/grading/course";
import {
  maxPossibleGrade,
  neededByLetter,
  neededOnFinal,
  neededOnRemaining,
  type Needed,
} from "@/lib/grading/solver";
import type { Course } from "@/lib/types";
import { WinDecorativeControls } from "./WinChrome";
import { WinTitleBar, WinTitleDragGrip } from "./DraggableWindowBoard";
import { WinNumberInput } from "./WinNumberInput";

export function describeNeeded(n: Needed | null): string {
  if (n === null) return "—";
  switch (n.status) {
    case "secured":
      return "Secured";
    case "reachable":
      return `${n.score.toFixed(2)}%`;
    case "unreachable":
      return "Out of reach";
    case "nothing_remaining":
      return n.met ? "Reached" : "Not reached";
  }
}

function neededPillClass(n: Needed | null): string {
  if (n === null) return "text-muted-foreground";
  if (n.status === "secured" || (n.status === "nothing_remaining" && n.met)) {
    return "win-pill-success inline-block px-1.5 py-0.5 text-xs font-black uppercase";
  }
  if (n.status === "unreachable" || (n.status === "nothing_remaining" && !n.met)) {
    return "win-pill-danger inline-block px-1.5 py-0.5 text-xs font-black uppercase";
  }
  return "font-mono font-bold tabular-nums text-foreground";
}

/** What each letter grade still takes, from the grading engine's solver. */
export function WhatDoINeed({ course }: { course: Course }) {
  const grades = useGpaScaleStore((s) => s.grades);
  const [target, setTarget] = useState("");

  const model = useMemo(() => toGradingCourse(course), [course]);
  const rows = useMemo(() => neededByLetter(model, grades), [model, grades]);
  const best = useMemo(() => maxPossibleGrade(model), [model]);
  const hasFinal = rows.some((r) => r.onFinal !== null);

  const t = Number(target);
  const custom =
    target !== "" && Number.isFinite(t)
      ? { remaining: neededOnRemaining(model, t), final: neededOnFinal(model, t) }
      : null;

  if (course.items.length === 0) return null;

  return (
    <section className="win-window" aria-labelledby="solver-heading">
      <WinTitleBar>
        <div className="flex items-center gap-2">
          <WinTitleDragGrip />
          <Calculator className="h-4 w-4" aria-hidden="true" />
          <h2 id="solver-heading" className="font-mono text-xs sm:text-sm">
            GRADE_SOLVER.EXE — WHAT DO I NEED?
          </h2>
        </div>
        <WinDecorativeControls />
      </WinTitleBar>

      <div className="p-4 sm:p-6 space-y-4">
        <p className="text-sm text-muted-foreground">
          The average you need on everything still to come
          {hasFinal ? ", and on the final if you keep your current average on everything else" : ""}.
          {" "}Highest grade still possible:{" "}
          <span className="font-mono font-black text-foreground tabular-nums">
            {best.toFixed(2)}%
          </span>
          .
        </p>

        <div className="win-well overflow-x-auto">
          <table className="win-table w-full min-w-[24rem] border-collapse text-sm">
            <thead>
              <tr className="border-b-2 border-[var(--win-dark)] bg-[var(--win-face-alt)] text-left text-xs font-black uppercase tracking-wider text-foreground">
                <th className="px-3 py-2.5">Grade</th>
                <th className="px-3 py-2.5">Needs</th>
                <th className="px-3 py-2.5">On everything left</th>
                {hasFinal ? <th className="px-3 py-2.5">On the final</th> : null}
              </tr>
            </thead>
            <tbody className="text-foreground">
              {rows.map((r) => (
                <tr key={r.letter} className="border-b border-[var(--win-shadow)] last:border-0">
                  <td className="px-3 py-2 font-mono font-black">{r.letter}</td>
                  <td className="px-3 py-2 font-mono tabular-nums text-muted-foreground">
                    {r.minPercent}%
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    <span className={neededPillClass(r.onRemaining)}>
                      {describeNeeded(r.onRemaining)}
                    </span>
                  </td>
                  {hasFinal ? (
                    <td className="px-3 py-2 tabular-nums">
                      <span className={neededPillClass(r.onFinal)}>
                        {describeNeeded(r.onFinal)}
                      </span>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <label className="win-panel flex flex-wrap items-center gap-2.5 p-3 text-xs font-black uppercase tracking-wider text-foreground">
          <span>Or a target of</span>
          <WinNumberInput
            min={0}
            max={100}
            step="any"
            buttonStep={1}
            value={target}
            onValueChange={setTarget}
            placeholder="%"
            aria-label="Target grade percentage"
            className="w-28"
          />
          <span>%</span>
          {custom ? (
            <span className="normal-case text-sm font-medium text-muted-foreground">
              needs{" "}
              <span className="font-mono font-black text-foreground">
                {describeNeeded(custom.remaining)}
              </span>{" "}
              on everything left
              {custom.final ? (
                <>
                  {" "}or{" "}
                  <span className="font-mono font-black text-foreground">
                    {describeNeeded(custom.final)}
                  </span>{" "}
                  on the final
                </>
              ) : null}
            </span>
          ) : null}
        </label>
      </div>
    </section>
  );
}
