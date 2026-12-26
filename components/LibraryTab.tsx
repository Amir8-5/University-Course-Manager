"use client";

import { useEffect, useState } from "react";
import { Loader2, Star } from "lucide-react";
import {
  getUserSchemeStatesAction,
  rateSchemeAction,
  recordSchemeCopyAction,
  reportSchemeAction,
} from "@/app/actions/library";
import { codePrefix, isLongEnough } from "@/lib/library/code";
import type { LibraryEntryDetail, LibrarySummary, UserSchemeState } from "@/lib/library/types";
import { useCoursesStore } from "@/lib/store";
import { withFreshIds } from "@/lib/syllabus/fresh-ids";
import type { UniversityId } from "@/lib/universities";
import { useSavedUniversity } from "@/lib/use-saved-university";
import { LibraryDisclaimer } from "./LibraryDisclaimer";
import { LibraryEntryCard } from "./LibraryEntryCard";
import { SyllabusImportPreview } from "./SyllabusImportPreview";
import { UniversityPicker } from "./UniversityPicker";

type Props = {
  courseId: string;
  initialCode?: string;
  existingItemCount: number;
  onApplied: (copiedSchemeId: string) => void;
};

export function LibraryTab({ courseId, initialCode = "", existingItemCount, onApplied }: Props) {
  const storage = useCoursesStore((s) => s.storage);
  const importSyllabus = useCoursesStore((s) => s.importSyllabus);
  const isSignedIn = storage === "account";

  const savedUniversity = useSavedUniversity();
  const [pickedUniversity, setUniversity] = useState<UniversityId | null>(null);
  const university = pickedUniversity ?? savedUniversity;
  const [typedQuery, setQuery] = useState<string | null>(null);
  const query = typedQuery ?? (initialCode ? codePrefix(initialCode, savedUniversity) : "");
  const [results, setResults] = useState<LibrarySummary[]>([]);
  const [states, setStates] = useState<Record<string, UserSchemeState>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewEntry, setPreviewEntry] = useState<LibraryEntryDetail | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [mode, setMode] = useState<"replace" | "append">("replace");
  const [ratingBusy, setRatingBusy] = useState<string | null>(null);

  useEffect(() => {
    const trimmed = query.trim();
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      if (!isLongEnough(trimmed)) {
        setResults([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/library/search?u=${encodeURIComponent(university)}&q=${encodeURIComponent(trimmed)}&page=1`,
          { signal: ctrl.signal },
        );
        if (!res.ok) throw new Error("Could not search the library.");
        const data = (await res.json()) as { entries: LibrarySummary[] };
        setResults(data.entries);
        if (isSignedIn && data.entries.length > 0) {
          getUserSchemeStatesAction(data.entries.map((e) => e.id))
            .then(setStates)
            .catch(() => {});
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Search failed.");
      } finally {
        setLoading(false);
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [university, query, isSignedIn]);

  const openPreview = async (entry: LibrarySummary) => {
    setError(null);
    setLoadingPreview(true);
    try {
      const res = await fetch(`/api/library/entries/${entry.id}`);
      if (!res.ok) throw new Error("Could not load scheme details.");
      setPreviewEntry((await res.json()) as LibraryEntryDetail);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load scheme.");
    } finally {
      setLoadingPreview(false);
    }
  };

  const apply = () => {
    if (!previewEntry) return;
    if (
      mode === "replace" &&
      existingItemCount > 0 &&
      !window.confirm(
        `Replace the course's ${existingItemCount} item(s), and its categories and grading rules, with this shared scheme?`,
      )
    ) {
      return;
    }
    const fresh = withFreshIds(previewEntry.scheme);
    const problem = importSyllabus(courseId, fresh, mode);
    if (problem) {
      setError(problem);
      return;
    }
    if (isSignedIn) {
      recordSchemeCopyAction(previewEntry.id).catch(() => {});
    }
    onApplied(previewEntry.id);
  };

  const handleRate = async (schemeId: string, stars: number) => {
    setRatingBusy(schemeId);
    try {
      const res = await rateSchemeAction(schemeId, stars);
      if (res.ok) {
        setStates((prev) => ({
          ...prev,
          [schemeId]: { ...(prev[schemeId] ?? { hasCopied: true, hasReported: false }), myRating: stars },
        }));
      } else {
        setError(res.error);
      }
    } catch {
      setError("Could not save your rating. Try again.");
    } finally {
      setRatingBusy(null);
    }
  };

  const handleReport = async (entry: LibrarySummary) => {
    const reason = window.prompt(`Why are you reporting ${entry.courseCode}?`);
    if (!reason || reason.trim().length < 3) return;
    try {
      await reportSchemeAction(entry.id, reason.trim());
      setStates((prev) => ({
        ...prev,
        [entry.id]: { ...(prev[entry.id] ?? { hasCopied: false, myRating: null }), hasReported: true },
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit report.");
    }
  };

  if (previewEntry) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-sm font-black text-foreground">
              {previewEntry.courseCode} — {previewEntry.title}
            </p>
            {previewEntry.note ? (
              <p className="text-xs text-muted-foreground">{previewEntry.note}</p>
            ) : null}
          </div>
          <button type="button" onClick={() => setPreviewEntry(null)} className="win-btn text-xs">
            Back
          </button>
        </div>

        <SyllabusImportPreview preview={previewEntry.scheme} truncated={false} />

        {error ? <div className="win-pill-warn p-3 text-xs font-bold">{error}</div> : null}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--win-shadow)]">
          <div className="flex items-center gap-3 text-xs font-bold">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                name="lib-import-mode"
                checked={mode === "replace"}
                onChange={() => setMode("replace")}
                className="win-radio"
              />
              Replace
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                name="lib-import-mode"
                checked={mode === "append"}
                onChange={() => setMode("append")}
                className="win-radio"
              />
              Add to existing
            </label>
          </div>
          <button type="button" onClick={apply} className="win-btn win-btn-primary text-xs">
            Use this grading
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-[200px_1fr]">
        <UniversityPicker value={university} onChange={setUniversity} />
        <div className="relative">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Course code or name (e.g. CSC384)"
            className="win-input block w-full pr-8 text-sm"
          />
          {loading || loadingPreview ? (
            <Loader2
              className="h-4 w-4 animate-spin absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
          ) : null}
        </div>
      </div>

      {error ? <div className="win-pill-warn p-2.5 text-xs font-bold">{error}</div> : null}

      {results.length > 0 ? (
        <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
          {results.map((entry) => {
            const st = states[entry.id];
            return (
              <LibraryEntryCard
                key={entry.id}
                entry={entry}
                onReport={isSignedIn ? handleReport : undefined}
                hasReported={st?.hasReported}
                actions={
                  <div className="flex items-center gap-2">
                    {isSignedIn && st?.hasCopied ? (
                      <div className="inline-flex items-center gap-0.5" title="Your rating">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            key={star}
                            type="button"
                            disabled={ratingBusy === entry.id}
                            onClick={() => handleRate(entry.id, star)}
                            className="cursor-pointer disabled:opacity-50"
                            aria-label={`Rate ${star} stars`}
                          >
                            <Star
                              className={`h-3.5 w-3.5 ${
                                (st.myRating ?? 0) >= star
                                  ? "fill-primary text-primary"
                                  : "text-muted-foreground"
                              }`}
                            />
                          </button>
                        ))}
                      </div>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => openPreview(entry)}
                      className="win-btn win-btn-primary text-xs px-2.5 py-1"
                    >
                      Preview
                    </button>
                  </div>
                }
              />
            );
          })}
        </div>
      ) : query.trim().length >= 2 && !loading ? (
        <p className="win-well p-4 text-center text-xs text-muted-foreground">
          No shared grading schemes matched &ldquo;{query.trim()}&rdquo;.
        </p>
      ) : (
        <p className="win-well p-4 text-center text-xs text-muted-foreground">
          Search by course code (2+ characters) or name (3+ characters) to copy a shared grading scheme.
        </p>
      )}

      <LibraryDisclaimer />
    </div>
  );
}
