"use client";

import { useCallback, useState } from "react";
import { Plus, FolderPlus } from "lucide-react";
import type { CourseStatus } from "@/lib/types";
import { useCoursesStore } from "@/lib/store";
import { currentDefaultTerm } from "@/lib/terms";
import { CreditHoursInput } from "./CreditHoursInput";
import { TermPicker } from "./TermPicker";
import { WinCloseButton, useEscapeKey } from "./WinChrome";
import { WinNumberInput } from "./WinNumberInput";

export function AddCourseDialog() {
  const addCourse = useCoursesStore((s) => s.addCourse);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<CourseStatus>("in_progress");
  const [title, setTitle] = useState("");
  const [code, setCode] = useState("");
  const [credits, setCredits] = useState("1");
  const [term, setTerm] = useState<string | null>(() => currentDefaultTerm());
  const [finalPercent, setFinalPercent] = useState("");

  const reset = useCallback(() => {
    setStatus("in_progress");
    setTitle("");
    setCode("");
    setCredits("1");
    setTerm(currentDefaultTerm());
    setFinalPercent("");
  }, []);

  const close = useCallback(() => {
    reset();
    setOpen(false);
  }, [reset]);

  useEscapeKey(open, close);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const n = parseFloat(credits);
    const fp =
      status === "completed"
        ? (() => {
            const v = parseFloat(finalPercent);
            return Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : null;
          })()
        : null;
    addCourse({
      title,
      code,
      creditHours: Number.isFinite(n) ? n : 0,
      status,
      term,
      finalPercent: status === "completed" ? fp : null,
    });
    close();
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="win-btn win-btn-primary"
      >
        <Plus className="h-4 w-4 stroke-[2.5]" aria-hidden="true" />
        Add course
      </button>

      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          role="presentation"
          onClick={close}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-course-title"
            className="win-window w-full max-w-md"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="win-titlebar">
              <div className="flex items-center gap-2">
                <FolderPlus className="h-4 w-4" aria-hidden="true" />
                <h2 id="add-course-title" className="font-mono text-xs sm:text-sm">
                  NEW_COURSE.WIZ — ADD COURSE
                </h2>
              </div>
              <WinCloseButton onClick={close} label="Close add course dialog" />
            </div>

            <form onSubmit={submit} className="p-5 flex flex-col gap-4">
              <fieldset className="space-y-2">
                <legend className="text-xs font-black uppercase tracking-wider text-foreground">
                  Course status
                </legend>
                <div className="grid grid-cols-3 gap-2">
                  <label className="win-panel flex cursor-pointer items-center gap-1.5 px-2.5 py-2 text-[11px] font-extrabold uppercase text-foreground has-[:checked]:bg-accent has-[:checked]:text-accent-foreground">
                    <input
                      type="radio"
                      name="course-status"
                      checked={status === "in_progress"}
                      onChange={() => setStatus("in_progress")}
                      className="win-radio"
                    />
                    <span>In progress</span>
                  </label>
                  <label className="win-panel flex cursor-pointer items-center gap-1.5 px-2.5 py-2 text-[11px] font-extrabold uppercase text-foreground has-[:checked]:bg-accent has-[:checked]:text-accent-foreground">
                    <input
                      type="radio"
                      name="course-status"
                      checked={status === "planned"}
                      onChange={() => setStatus("planned")}
                      className="win-radio"
                    />
                    <span>Planned</span>
                  </label>
                  <label className="win-panel flex cursor-pointer items-center gap-1.5 px-2.5 py-2 text-[11px] font-extrabold uppercase text-foreground has-[:checked]:bg-accent has-[:checked]:text-accent-foreground">
                    <input
                      type="radio"
                      name="course-status"
                      checked={status === "completed"}
                      onChange={() => setStatus("completed")}
                      className="win-radio"
                    />
                    <span>Completed</span>
                  </label>
                </div>
              </fieldset>

              {status === "completed" ? (
                <label className="block text-xs font-black uppercase tracking-wider text-foreground">
                  Final grade (%)
                  <WinNumberInput
                    required
                    min={0}
                    max={100}
                    step={0.01}
                    buttonStep={1}
                    value={finalPercent}
                    onValueChange={setFinalPercent}
                    aria-label="Final grade percentage"
                    className="mt-1 flex w-full"
                    placeholder="e.g. 87.5"
                  />
                </label>
              ) : null}

              <label className="block text-xs font-black uppercase tracking-wider text-foreground">
                Title
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="win-input mt-1 w-full"
                  placeholder="e.g. Linear Algebra"
                />
              </label>

              <label className="block text-xs font-black uppercase tracking-wider text-foreground">
                Code{" "}
                <span className="font-semibold text-muted-foreground">(optional)</span>
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  className="win-input mt-1 w-full font-mono"
                  placeholder="e.g. MATH 201"
                />
              </label>

              <div className="space-y-1">
                <label
                  htmlFor="add-course-credits"
                  className="block text-xs font-black uppercase tracking-wider text-foreground"
                >
                  Credit hours
                </label>
                <CreditHoursInput
                  id="add-course-credits"
                  value={credits}
                  onChange={setCredits}
                />
              </div>

              <div className="space-y-1">
                <span className="block text-xs font-black uppercase tracking-wider text-foreground">
                  Term{" "}
                  <span className="font-semibold text-muted-foreground">(optional)</span>
                </span>
                <TermPicker
                  value={term}
                  onChange={setTerm}
                  ariaLabelPrefix="New course term"
                />
              </div>

              <div className="mt-2 flex justify-end gap-2.5 border-t-2 border-[var(--win-shadow)] pt-4">
                <button type="button" onClick={close} className="win-btn">
                  Cancel
                </button>
                <button type="submit" className="win-btn win-btn-primary">
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}
