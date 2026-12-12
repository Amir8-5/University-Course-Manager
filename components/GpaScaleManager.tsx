"use client";

import { useCallback, useState } from "react";
import { useGpaScaleStore } from "@/lib/gpa-store";
import type { GpaScaleType } from "@/lib/gpa-scales";
import { RotateCcw, Settings } from "lucide-react";
import { WinCloseButton, useEscapeKey } from "./WinChrome";
import { WinNumberInput } from "./WinNumberInput";

export function GpaScaleManager() {
  const [open, setOpen] = useState(false);
  const scaleType = useGpaScaleStore((s) => s.scaleType);
  const grades = useGpaScaleStore((s) => s.grades);
  const setScaleType = useGpaScaleStore((s) => s.setScaleType);
  const updateGradeRow = useGpaScaleStore((s) => s.updateGradeRow);
  const resetToDefaults = useGpaScaleStore((s) => s.resetToDefaults);

  const close = useCallback(() => setOpen(false), []);
  useEscapeKey(open, close);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="win-btn"
      >
        <Settings className="h-4 w-4" aria-hidden="true" />
        GPA Scale ({scaleType})
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          role="presentation"
          onClick={close}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="gpa-scale-title"
            className="win-window flex max-h-[90vh] w-full max-w-lg flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="win-titlebar shrink-0">
              <div className="flex items-center gap-2">
                <Settings className="h-4 w-4" aria-hidden="true" />
                <h2 id="gpa-scale-title" className="font-mono text-xs sm:text-sm">
                  GPA_SCALE.CPL — SCALE SETTINGS
                </h2>
              </div>
              <WinCloseButton onClick={close} label="Close GPA scale dialog" />
            </div>

            <div className="overflow-y-auto p-5 space-y-5">
              {/* Scale type toggle */}
              <fieldset>
                <legend className="text-xs font-black uppercase tracking-wider text-foreground mb-2.5">
                  Scale Type
                </legend>
                <div className="grid grid-cols-2 gap-3">
                  {(["4.0", "9.0"] as GpaScaleType[]).map((type) => (
                    <button
                      key={type}
                      type="button"
                      aria-pressed={scaleType === type}
                      onClick={() => setScaleType(type)}
                      className={`win-btn py-2.5 text-sm ${
                        scaleType === type ? "win-btn-primary" : ""
                      }`}
                    >
                      {type} Scale
                    </button>
                  ))}
                </div>
              </fieldset>

              {/* Editable grade table */}
              <div className="win-panel p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="text-xs font-black uppercase tracking-wider text-foreground">
                    Grade Thresholds
                  </h3>
                  <button
                    type="button"
                    onClick={resetToDefaults}
                    className="win-btn py-1 px-2.5 text-xs"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Reset
                  </button>
                </div>

                <div className="win-well overflow-x-auto">
                  <table className="win-table w-full border-collapse text-sm">
                    <thead>
                      <tr className="border-b-2 border-[var(--win-dark)] bg-[var(--win-face-alt)] text-left text-xs font-black uppercase text-foreground">
                        <th className="px-3 py-2">Letter</th>
                        <th className="px-3 py-2">Min %</th>
                        <th className="px-3 py-2">GPA Points</th>
                      </tr>
                    </thead>
                    <tbody>
                      {grades.map((row, idx) => (
                        <tr
                          key={row.letter}
                          className="border-b border-[var(--win-shadow)] last:border-0"
                        >
                          <td className="px-3 py-2 font-mono font-black text-foreground">
                            {row.letter}
                          </td>
                          <td className="px-3 py-1.5">
                            {row.letter === "F" ? (
                              <span className="font-mono tabular-nums text-muted-foreground">
                                0
                              </span>
                            ) : (
                              <WinNumberInput
                                min={0}
                                max={100}
                                step={1}
                                aria-label={`Minimum percentage for ${row.letter}`}
                                value={row.minPercent}
                                onValueChange={(raw) => {
                                  const v = parseInt(raw);
                                  if (Number.isFinite(v)) {
                                    updateGradeRow(idx, {
                                      minPercent: Math.min(100, Math.max(0, v)),
                                    });
                                  }
                                }}
                                className="w-24"
                                inputClassName="py-1"
                              />
                            )}
                          </td>
                          <td className="px-3 py-2 font-mono font-bold tabular-nums text-foreground">
                            {row.gpaPoints.toFixed(1)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <p className="text-xs text-muted-foreground">
                Changes are saved automatically and apply to all courses.
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
