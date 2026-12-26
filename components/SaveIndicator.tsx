"use client";

import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { useGpaScaleStore } from "@/lib/gpa-store";
import type { SaveStatus } from "@/lib/save-queue";
import { useCoursesStore } from "@/lib/store";
import { useTasksStore } from "@/lib/task-store";

/** One status for everything that saves: a failure matters most, then work in progress. */
export function combineSaveStatus(statuses: SaveStatus[]): SaveStatus {
  return (["error", "saving", "saved"] as const).find((s) => statuses.includes(s)) ?? "idle";
}

export function SaveIndicator() {
  const courses = useCoursesStore((s) => s.saveStatus);
  const tasks = useTasksStore((s) => s.saveStatus);
  const scale = useGpaScaleStore((s) => s.saveStatus);
  const saveStatus = combineSaveStatus([courses, tasks, scale]);
  const retry = () => {
    useCoursesStore.getState().retryFailedSaves();
    useTasksStore.getState().retryFailedSaves();
    useGpaScaleStore.getState().retryFailedSaves();
  };
  const storage = useCoursesStore((s) => s.storage);

  if (saveStatus === "idle") return null;

  if (saveStatus === "error") {
    return (
      <button
        type="button"
        onClick={retry}
        role="alert"
        className="win-btn win-btn-danger py-1 px-2.5 text-xs"
      >
        <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
        {storage === "browser" ? "Couldn't save in this browser · Retry" : "Save failed · Retry"}
      </button>
    );
  }

  return (
    <span
      aria-live="polite"
      className="win-status-pane font-mono text-xs font-bold uppercase tracking-wide text-foreground tabular-nums"
    >
      {saveStatus === "saving" ? (
        <>
          <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" aria-hidden="true" />
          Saving…
        </>
      ) : (
        <>
          <CheckCircle2 className="h-3.5 w-3.5 text-secondary" aria-hidden="true" />
          Saved
        </>
      )}
    </span>
  );
}
