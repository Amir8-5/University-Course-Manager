"use client";

import { useCoursesStore } from "@/lib/store";

export function SaveIndicator() {
  const saveStatus = useCoursesStore((s) => s.saveStatus);
  const retry = useCoursesStore((s) => s.retryFailedSaves);

  if (saveStatus === "idle") return null;

  if (saveStatus === "error") {
    return (
      <button
        type="button"
        onClick={retry}
        role="alert"
        className="border-[3px] border-foreground bg-primary px-2 py-1 text-xs font-black uppercase text-primary-foreground hover:bg-accent hover:text-accent-foreground"
      >
        Save failed · Retry
      </button>
    );
  }

  return (
    <span
      aria-live="polite"
      className="text-xs font-black uppercase tracking-wider text-muted-foreground tabular-nums"
    >
      {saveStatus === "saving" ? "Saving…" : "Saved ✓"}
    </span>
  );
}
