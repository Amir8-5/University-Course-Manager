"use client";

import { Plus, Trash2 } from "lucide-react";
import { useCoursesStore } from "@/lib/store";
import { defaultCategoryWeight } from "@/lib/grading/engine";
import { isStandalone } from "@/lib/grading/course";
import type { CourseResult, GradingScheme } from "@/lib/grading/types";
import type { Course } from "@/lib/types";

const INPUT =
  "border-[3px] border-foreground bg-background px-2 py-1.5 text-sm font-bold text-foreground outline-none focus:border-primary focus:shadow-[4px_4px_0_0_var(--primary)]";
const LABEL = "text-sm font-bold uppercase text-foreground";

/** Final-exam rule, bonus and alternative weighting schemes for a course. */
export function GradingSettings({ course, result }: { course: Course; result: CourseResult }) {
  const updateGrading = useCoursesStore((s) => s.updateGrading);
  const g = course.grading;
  const update = (patch: Parameters<typeof updateGrading>[1]) => updateGrading(course.id, patch);

  // Everything that carries weight: categories, then items weighted on their own.
  const parts = [
    ...g.categories.map((c) => ({ id: c.id, name: c.name || "Unnamed category", weight: defaultCategoryWeight(c) })),
    ...course.items
      .filter((i) => isStandalone(i, g))
      .map((i) => ({ id: i.id, name: i.name || "Unnamed item", weight: i.weight })),
  ];
  const rule = g.finalExamRule ?? { minPercent: 40, capPercent: null };
  const setScheme = (id: string, patch: Partial<GradingScheme>) =>
    update({ schemes: g.schemes.map((s) => (s.id === id ? { ...s, ...patch } : s)) });

  return (
    <section className="mt-8 border-[3px] border-foreground bg-card p-6 shadow-[8px_8px_0_0_var(--foreground)]">
      <h2 className="text-2xl font-black uppercase tracking-widest text-foreground inline-block border-b-4 border-primary pb-1">
        Grading rules
      </h2>

      <div className="mt-4 flex flex-wrap items-end gap-4">
        <label className={LABEL}>
          Final exam
          <select
            value={g.finalCategoryId ?? ""}
            onChange={(e) =>
              update({ finalCategoryId: e.target.value || null, finalExamRule: e.target.value ? rule : null })
            }
            className={`${INPUT} mt-1 block min-w-[12rem]`}
          >
            <option value="">No minimum</option>
            {parts.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        {g.finalCategoryId ? (
          <>
            <label className={LABEL}>
              Minimum (%)
              <input
                type="number"
                min={0}
                max={100}
                step="any"
                value={rule.minPercent}
                onChange={(e) => update({ finalExamRule: { ...rule, minPercent: Number(e.target.value) } })}
                className={`${INPUT} mt-1 block w-24 tabular-nums`}
              />
            </label>
            <label className={LABEL}>
              Below it
              <select
                value={rule.capPercent === null ? "fail" : "cap"}
                onChange={(e) =>
                  update({ finalExamRule: { ...rule, capPercent: e.target.value === "fail" ? null : 47 } })
                }
                className={`${INPUT} mt-1 block`}
              >
                <option value="fail">The course is failed</option>
                <option value="cap">The grade is capped</option>
              </select>
            </label>
            {rule.capPercent !== null ? (
              <label className={LABEL}>
                Cap (%)
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="any"
                  value={rule.capPercent}
                  onChange={(e) => update({ finalExamRule: { ...rule, capPercent: Number(e.target.value) } })}
                  className={`${INPUT} mt-1 block w-24 tabular-nums`}
                />
              </label>
            ) : null}
          </>
        ) : null}
        <label className={LABEL} title="Percentage points added to the course grade, e.g. for surveys">
          Bonus (points)
          <input
            type="number"
            min={0}
            max={100}
            step="any"
            value={g.bonusPoints}
            onChange={(e) => update({ bonusPoints: Number(e.target.value) })}
            className={`${INPUT} mt-1 block w-24 tabular-nums`}
          />
        </label>
      </div>

      <h3 className="mt-6 text-lg font-black uppercase text-foreground">Alternative weightings</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        If the syllabus says the better of several weightings counts, add each alternative here. Once
        everything is graded, your grade uses whichever is highest, including the weights listed above.
        Until then, the current grade uses the weights listed above.
        {g.schemes.length > 0 ? (
          <>
            {" "}In use now: <span className="font-bold text-foreground">{result.scheme.name}</span>.
          </>
        ) : null}
      </p>

      <div className="mt-3 space-y-4">
        {g.schemes.map((scheme) => (
          <div key={scheme.id} className="border-[3px] border-foreground p-3">
            <div className="flex items-center gap-2">
              <input
                value={scheme.name}
                onChange={(e) => setScheme(scheme.id, { name: e.target.value })}
                aria-label="Weighting name"
                className={`${INPUT} flex-1`}
              />
              <button
                type="button"
                onClick={() => update({ schemes: g.schemes.filter((s) => s.id !== scheme.id) })}
                className="p-2 text-foreground hover:bg-destructive hover:text-destructive-foreground"
                aria-label={`Delete ${scheme.name}`}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-2 flex flex-wrap gap-3">
              {parts.map((p) => (
                <label key={p.id} className="text-xs font-bold uppercase text-muted-foreground">
                  {p.name}
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="any"
                    value={scheme.weights[p.id] ?? p.weight}
                    onChange={(e) =>
                      setScheme(scheme.id, { weights: { ...scheme.weights, [p.id]: Number(e.target.value) } })
                    }
                    className={`${INPUT} mt-1 block w-20 tabular-nums`}
                  />
                </label>
              ))}
            </div>
          </div>
        ))}
        {g.schemes.length < 10 && parts.length > 0 ? (
          <button
            type="button"
            onClick={() =>
              update({
                schemes: [
                  ...g.schemes,
                  {
                    id: crypto.randomUUID(),
                    name: `Weighting ${g.schemes.length + 2}`,
                    weights: Object.fromEntries(parts.map((p) => [p.id, p.weight])),
                  },
                ],
              })
            }
            className="inline-flex items-center gap-1 border-[3px] border-foreground bg-card px-3 py-1.5 text-sm font-black uppercase text-foreground transition-all hover:bg-accent hover:shadow-[4px_4px_0_0_var(--foreground)]"
          >
            <Plus className="h-4 w-4" /> Add weighting
          </button>
        ) : null}
      </div>
    </section>
  );
}
