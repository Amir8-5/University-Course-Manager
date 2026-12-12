"use client";

import { useMemo, useState } from "react";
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

const INPUT =
  "border-[3px] border-foreground bg-background px-2 py-1.5 text-sm font-bold text-foreground outline-none focus:border-primary focus:shadow-[4px_4px_0_0_var(--primary)]";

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
    <section className="mt-8 border-[3px] border-foreground bg-card p-6 shadow-[8px_8px_0_0_var(--foreground)]">
      <h2 className="text-2xl font-black uppercase tracking-widest text-foreground inline-block border-b-4 border-primary pb-1">
        What do I need?
      </h2>
      <p className="mt-3 text-muted-foreground">
        The average you need on everything still to come
        {hasFinal ? ", and on the final if you keep your current average on everything else" : ""}.
        Highest grade still possible: <span className="font-bold text-foreground tabular-nums">{best.toFixed(2)}%</span>.
      </p>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[24rem] border-collapse text-base font-bold">
          <thead>
            <tr className="border-b border-border bg-muted/50 text-left text-muted-foreground">
              <th className="px-3 py-2 font-medium">Grade</th>
              <th className="px-3 py-2 font-medium">Needs</th>
              <th className="px-3 py-2 font-medium">On everything left</th>
              {hasFinal ? <th className="px-3 py-2 font-medium">On the final</th> : null}
            </tr>
          </thead>
          <tbody className="text-foreground">
            {rows.map((r) => (
              <tr key={r.letter} className="border-b border-border last:border-0">
                <td className="px-3 py-2 font-black">{r.letter}</td>
                <td className="px-3 py-2 tabular-nums">{r.minPercent}%</td>
                <td className="px-3 py-2 tabular-nums">{describeNeeded(r.onRemaining)}</td>
                {hasFinal ? <td className="px-3 py-2 tabular-nums">{describeNeeded(r.onFinal)}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <label className="mt-4 flex flex-wrap items-center gap-2 text-sm font-bold uppercase text-foreground">
        Or a target of
        <input
          type="number"
          min={0}
          max={100}
          step="any"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          placeholder="%"
          className={`${INPUT} w-24 tabular-nums`}
        />
        %
        {custom ? (
          <span className="normal-case font-normal text-muted-foreground">
            needs <span className="font-bold text-foreground">{describeNeeded(custom.remaining)}</span> on
            everything left
            {custom.final ? (
              <>
                {" "}or <span className="font-bold text-foreground">{describeNeeded(custom.final)}</span> on the final
              </>
            ) : null}
          </span>
        ) : null}
      </label>
    </section>
  );
}
