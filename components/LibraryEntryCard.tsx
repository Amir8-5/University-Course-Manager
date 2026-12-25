"use client";

import type { ReactNode } from "react";
import { Copy, Flag, Star } from "lucide-react";
import { formatSchemeTerm, type LibrarySummary } from "@/lib/library/types";

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric" });
}

type Props = {
  entry: LibrarySummary;
  actions?: ReactNode;
  onReport?: (entry: LibrarySummary) => void;
  hasReported?: boolean;
};

export function LibraryEntryCard({ entry, actions, onReport, hasReported }: Props) {
  return (
    <div className="win-panel p-3 sm:p-4 flex flex-col gap-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-black text-foreground">{entry.courseCode}</span>
            <span className="win-pill px-2 py-0.5 text-[10px] font-black uppercase">
              {formatSchemeTerm(entry.term)}
            </span>
          </div>
          <p className="mt-0.5 text-sm font-bold text-foreground truncate">{entry.title}</p>
        </div>

        <div className="flex items-center gap-3 text-xs text-muted-foreground shrink-0">
          <span className="inline-flex items-center gap-1 font-mono tabular-nums" title="Copies">
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            {entry.copies}
          </span>
          <span className="inline-flex items-center gap-1 font-mono tabular-nums">
            <Star className="h-3.5 w-3.5" aria-hidden="true" />
            {entry.rating !== null
              ? `${entry.rating.toFixed(1)} (${entry.ratingCount})`
              : "Fewer than 3 ratings"}
          </span>
        </div>
      </div>

      {entry.note ? (
        <p className="text-xs text-foreground/90 bg-[var(--win-face-alt)] px-2.5 py-1.5 border border-[var(--win-shadow)]">
          {entry.note}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-muted-foreground">
        <span>
          {entry.categoryCount} categories · {entry.itemCount} items · Published{" "}
          {formatShortDate(entry.publishedAt)}
          {entry.updatedAt !== entry.publishedAt
            ? ` (updated ${formatShortDate(entry.updatedAt)})`
            : ""}
        </span>

        <div className="flex items-center gap-2">
          {onReport ? (
            <button
              type="button"
              disabled={hasReported}
              onClick={() => onReport(entry)}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-muted-foreground hover:text-destructive disabled:opacity-50 cursor-pointer disabled:cursor-default"
            >
              <Flag className="h-3 w-3" aria-hidden="true" />
              {hasReported ? "Reported" : "Report"}
            </button>
          ) : null}
          {actions}
        </div>
      </div>
    </div>
  );
}
