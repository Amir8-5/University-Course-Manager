"use client";

import { useCallback, useState } from "react";
import { useGpaScaleStore } from "@/lib/gpa-store";
import {
  GPA_SCALE_PRESETS,
  isPercentageScale,
  maxGpaForScale,
} from "@/lib/gpa-scales";
import { RotateCcw, Settings, X } from "lucide-react";
import { WinCloseButton, useEscapeKey } from "./WinChrome";
import { WinNumberInput } from "./WinNumberInput";

export function GpaScaleManager({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const scaleType = useGpaScaleStore((s) => s.scaleType);
  const grades = useGpaScaleStore((s) => s.grades);
  const priorRecord = useGpaScaleStore((s) => s.priorRecord);
  const setScaleType = useGpaScaleStore((s) => s.setScaleType);
  const updateGradeRow = useGpaScaleStore((s) => s.updateGradeRow);
  const setPriorRecord = useGpaScaleStore((s) => s.setPriorRecord);
  const resetToDefaults = useGpaScaleStore((s) => s.resetToDefaults);

  const [open, setOpen] = useState(defaultOpen);
  const [priorCredits, setPriorCredits] = useState(() =>
    priorRecord ? String(priorRecord.credits) : "",
  );
  const [priorGpa, setPriorGpa] = useState(() =>
    priorRecord ? String(priorRecord.gpa) : "",
  );

  const close = useCallback(() => setOpen(false), []);
  useEscapeKey(open, close);

  const openDialog = () => {
    setPriorCredits(priorRecord ? String(priorRecord.credits) : "");
    setPriorGpa(priorRecord ? String(priorRecord.gpa) : "");
    setOpen(true);
  };

  const percentage = isPercentageScale(scaleType);
  const maxGpa = maxGpaForScale(scaleType, grades);
  const activePreset =
    GPA_SCALE_PRESETS.find((p) => p.id === scaleType) ?? GPA_SCALE_PRESETS[0];

  const applyPrior = (rawCredits: string, rawGpa: string) => {
    const cTrim = rawCredits.trim();
    const gTrim = rawGpa.trim();
    if (cTrim === "" && gTrim === "") {
      setPriorRecord(null);
      return;
    }
    const c = parseFloat(cTrim);
    const g = parseFloat(gTrim);
    if (Number.isFinite(c) && c > 0 && Number.isFinite(g) && g >= 0) {
      setPriorRecord({ credits: c, gpa: Math.min(maxGpa, g) });
    }
  };

  const clearPrior = () => {
    setPriorCredits("");
    setPriorGpa("");
    setPriorRecord(null);
  };

  return (
    <>
      <button type="button" onClick={openDialog} className="win-btn">
        <Settings className="h-4 w-4" aria-hidden="true" />
        Scale: {activePreset.shortLabel}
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
            className="win-window flex max-h-[90vh] w-full max-w-xl flex-col"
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
              {/* Scale type presets */}
              <fieldset>
                <legend className="mb-2.5 text-xs font-black uppercase tracking-wider text-foreground">
                  Scale Preset
                </legend>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {GPA_SCALE_PRESETS.map((preset) => {
                    const active = scaleType === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setScaleType(preset.id)}
                        className={`win-btn flex-col items-start gap-0.5 px-3 py-2 text-left ${
                          active ? "win-btn-primary" : ""
                        }`}
                      >
                        <span className="font-mono text-sm font-black">
                          {preset.shortLabel}
                        </span>
                        <span
                          className={`text-[11px] font-medium leading-tight ${
                            active ? "text-primary-foreground/90" : "text-muted-foreground"
                          }`}
                        >
                          {preset.description}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              {/* Prior Academic Record */}
              <div className="win-panel p-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h3 className="text-xs font-black uppercase tracking-wider text-foreground">
                    Prior Academic Record
                  </h3>
                  <button
                    type="button"
                    onClick={clearPrior}
                    disabled={!priorRecord && priorCredits === "" && priorGpa === ""}
                    className="win-btn px-2 py-1 text-xs"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    Clear
                  </button>
                </div>
                <p className="mb-3 text-xs text-muted-foreground">
                  Include credits and {percentage ? "average %" : "GPA"} from earlier terms
                  in your cumulative calculation.
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-xs font-black uppercase tracking-wider text-foreground">
                    Prior Credits
                    <WinNumberInput
                      min={0}
                      max={1000}
                      step={0.5}
                      buttonStep={0.5}
                      placeholder="e.g. 15"
                      aria-label="Prior credits"
                      value={priorCredits}
                      onValueChange={(raw) => {
                        setPriorCredits(raw);
                        applyPrior(raw, priorGpa);
                      }}
                      className="mt-1 flex w-full"
                      inputClassName="py-1"
                    />
                  </label>
                  <label className="block text-xs font-black uppercase tracking-wider text-foreground">
                    {percentage ? "Prior Avg (%)" : "Prior GPA"}
                    <WinNumberInput
                      min={0}
                      max={maxGpa}
                      step={percentage ? 0.1 : 0.01}
                      buttonStep={percentage ? 1 : 0.1}
                      placeholder={percentage ? "e.g. 82.5" : "e.g. 3.65"}
                      aria-label={percentage ? "Prior average percentage" : "Prior GPA"}
                      value={priorGpa}
                      onValueChange={(raw) => {
                        setPriorGpa(raw);
                        applyPrior(priorCredits, raw);
                      }}
                      className="mt-1 flex w-full"
                      inputClassName="py-1"
                    />
                  </label>
                </div>
              </div>

              {/* Editable grade table */}
              <div className="win-panel p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="text-xs font-black uppercase tracking-wider text-foreground">
                    Grade Thresholds
                  </h3>
                  <button
                    type="button"
                    onClick={resetToDefaults}
                    className="win-btn px-2.5 py-1 text-xs"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Reset
                  </button>
                </div>

                {percentage ? (
                  <p className="mb-3 border-l-4 border-primary bg-[var(--win-face-alt)] px-3 py-2 text-xs text-foreground">
                    The 100% scale averages raw percentages directly. Thresholds below only
                    map letter grades.
                  </p>
                ) : null}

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
                                  const v = parseInt(raw, 10);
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
                          <td className="px-3 py-1.5">
                            {percentage ? (
                              <span className="font-mono font-bold tabular-nums text-muted-foreground">
                                {row.gpaPoints.toFixed(1)}
                              </span>
                            ) : (
                              <WinNumberInput
                                min={0}
                                max={100}
                                step={0.1}
                                buttonStep={0.1}
                                aria-label={`GPA points for ${row.letter}`}
                                value={row.gpaPoints}
                                onValueChange={(raw) => {
                                  const v = parseFloat(raw);
                                  if (Number.isFinite(v)) {
                                    updateGradeRow(idx, {
                                      gpaPoints: Math.min(100, Math.max(0, v)),
                                    });
                                  }
                                }}
                                className="w-24"
                                inputClassName="py-1"
                              />
                            )}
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
