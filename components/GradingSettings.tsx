"use client";

import { Plus, Sliders, Trash2 } from "lucide-react";
import { useCoursesStore } from "@/lib/store";
import { defaultCategoryWeight } from "@/lib/grading/engine";
import { isStandalone } from "@/lib/grading/course";
import type { CourseResult, GradingScheme } from "@/lib/grading/types";
import type { Course } from "@/lib/types";
import { WinDecorativeControls } from "./WinChrome";
import { WinTitleBar, WinTitleDragGrip } from "./DraggableWindowBoard";
import { WinNumberInput } from "./WinNumberInput";

const LABEL = "text-xs font-black uppercase tracking-wider text-foreground";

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
    <section className="win-window" aria-labelledby="grading-rules-heading">
      <WinTitleBar>
        <div className="flex items-center gap-2">
          <WinTitleDragGrip />
          <Sliders className="h-4 w-4" aria-hidden="true" />
          <h2 id="grading-rules-heading" className="font-mono text-xs sm:text-sm">
            GRADING_RULES.CPL — RULES &amp; ALTERNATIVE WEIGHTINGS
          </h2>
        </div>
        <WinDecorativeControls />
      </WinTitleBar>

      <div className="p-4 sm:p-6 space-y-6">
        <div className="win-panel flex flex-wrap items-end gap-4 p-4">
          <label className={LABEL}>
            Final exam
            <select
              value={g.finalCategoryId ?? ""}
              onChange={(e) =>
                update({ finalCategoryId: e.target.value || null, finalExamRule: e.target.value ? rule : null })
              }
              className="win-input mt-1 block min-w-[12rem]"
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
                <WinNumberInput
                  min={0}
                  max={100}
                  step="any"
                  buttonStep={1}
                  value={rule.minPercent}
                  onValueChange={(v) => update({ finalExamRule: { ...rule, minPercent: Number(v) } })}
                  aria-label="Final exam minimum percentage"
                  className="mt-1 flex w-28"
                />
              </label>
              <label className={LABEL}>
                Below it
                <select
                  value={rule.capPercent === null ? "fail" : "cap"}
                  onChange={(e) =>
                    update({ finalExamRule: { ...rule, capPercent: e.target.value === "fail" ? null : 47 } })
                  }
                  className="win-input mt-1 block"
                >
                  <option value="fail">The course is failed</option>
                  <option value="cap">The grade is capped</option>
                </select>
              </label>
              {rule.capPercent !== null ? (
                <label className={LABEL}>
                  Cap (%)
                  <WinNumberInput
                    min={0}
                    max={100}
                    step="any"
                    buttonStep={1}
                    value={rule.capPercent}
                    onValueChange={(v) => update({ finalExamRule: { ...rule, capPercent: Number(v) } })}
                    aria-label="Grade cap percentage"
                    className="mt-1 flex w-28"
                  />
                </label>
              ) : null}
            </>
          ) : null}
          <label className={LABEL} title="Percentage points added to the course grade, e.g. for surveys">
            Bonus (points)
            <WinNumberInput
              min={0}
              max={100}
              step="any"
              buttonStep={0.5}
              value={g.bonusPoints}
              onValueChange={(v) => update({ bonusPoints: Number(v) })}
              aria-label="Bonus points"
              className="mt-1 flex w-28"
            />
          </label>
        </div>

        <div>
          <h3 className="text-sm font-black uppercase tracking-wider text-foreground">
            Alternative weightings
          </h3>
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

          <div className="mt-4 space-y-4">
            {g.schemes.map((scheme) => (
              <div key={scheme.id} className="win-panel p-4">
                <div className="flex items-center gap-2">
                  <input
                    value={scheme.name}
                    onChange={(e) => setScheme(scheme.id, { name: e.target.value })}
                    aria-label="Weighting name"
                    className="win-input flex-1 font-bold"
                  />
                  <button
                    type="button"
                    onClick={() => update({ schemes: g.schemes.filter((s) => s.id !== scheme.id) })}
                    className="win-btn win-btn-danger win-btn-icon"
                    aria-label={`Delete ${scheme.name}`}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                <div className="mt-3 flex flex-wrap gap-3">
                  {parts.map((p) => (
                    <label key={p.id} className="text-xs font-bold uppercase text-muted-foreground">
                      {p.name}
                      <WinNumberInput
                        min={0}
                        max={100}
                        step="any"
                        buttonStep={1}
                        value={scheme.weights[p.id] ?? p.weight}
                        onValueChange={(v) =>
                          setScheme(scheme.id, { weights: { ...scheme.weights, [p.id]: Number(v) } })
                        }
                        aria-label={`${p.name} weight`}
                        className="mt-1 flex w-24"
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
                className="win-btn"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add weighting
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
