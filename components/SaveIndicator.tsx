"use client";

import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { useCoursesStore } from "@/lib/store";

export function SaveIndicator() {
  const saveStatus = useCoursesStore((s) => s.saveStatus);
  const retry = useCoursesStore((s) => s.retryFailedSaves);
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
