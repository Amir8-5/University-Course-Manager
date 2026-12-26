"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Loader2, Search } from "lucide-react";
import { isLongEnough } from "@/lib/library/code";
import type { LibrarySummary } from "@/lib/library/types";
import type { UniversityId } from "@/lib/universities";
import { useSavedUniversity } from "@/lib/use-saved-university";
import { LibraryDisclaimer } from "./LibraryDisclaimer";
import { LibraryEntryCard } from "./LibraryEntryCard";
import { UniversityPicker } from "./UniversityPicker";
import { UseSchemeDialog } from "./UseSchemeDialog";
import { WinDecorativeControls } from "./WinChrome";

type Props = {
  initialUniversity: UniversityId;
  initialQuery: string;
  initialResults: LibrarySummary[];
  initialHasMore: boolean;
};

export function LibrarySearchClient({
  initialUniversity,
  initialQuery,
  initialResults,
  initialHasMore,
}: Props) {
  const router = useRouter();
  const savedUniversity = useSavedUniversity();
  const [pickedUniversity, setUniversity] = useState<UniversityId | null>(null);
  // A link with a search in it says which university it's for.
  const university = pickedUniversity ?? (initialQuery ? initialUniversity : savedUniversity);
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<LibrarySummary[]>(initialResults);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<LibrarySummary | null>(null);
  const initializedRef = useRef(false);

  useEffect(() => {
    if (!initializedRef.current) {
      initializedRef.current = true;
      return;
    }

    const trimmed = query.trim();
    const timer = setTimeout(() => {
      const params = new URLSearchParams();
      params.set("u", university);
      if (trimmed) params.set("q", trimmed);
      router.replace(`/library?${params.toString()}`, { scroll: false });
    }, 300);

    const ctrl = new AbortController();
    const fetchTimer = setTimeout(async () => {
      if (!isLongEnough(trimmed)) {
        setResults([]);
        setHasMore(false);
        setLoading(false);
        setError(null);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/library/search?u=${encodeURIComponent(university)}&q=${encodeURIComponent(trimmed)}&page=1`,
          { signal: ctrl.signal },
        );
        if (!res.ok) {
          throw new Error(res.status === 429 ? "Too many searches. Wait a moment." : "Search failed.");
        }
        const data = (await res.json()) as { entries: LibrarySummary[]; hasMore: boolean };
        setResults(data.entries);
        setHasMore(data.hasMore);
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Search failed.");
      } finally {
        setLoading(false);
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      clearTimeout(fetchTimer);
      ctrl.abort();
    };
  }, [university, query, router]);

  return (
    <main id="main-content" className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6">
      <div className="win-window">
        <div className="win-titlebar">
          <div className="flex items-center gap-2">
            <Search className="h-4 w-4" aria-hidden="true" />
            <h1 className="font-mono text-xs sm:text-sm">SCHEME_LIBRARY.EXE — SEARCH</h1>
          </div>
          <WinDecorativeControls />
        </div>

        <div className="p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link href="/" className="win-btn text-xs">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back
            </Link>
            <p className="text-xs text-muted-foreground">
              Browse anonymous grading schemes shared by students. Grades are never included.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-[240px_1fr]">
            <div>
              <label htmlFor="lib-uni" className="block text-xs font-black uppercase text-foreground mb-1">
                University
              </label>
              <UniversityPicker id="lib-uni" value={university} onChange={setUniversity} />
            </div>

            <div>
              <label htmlFor="lib-q" className="block text-xs font-black uppercase text-foreground mb-1">
                Course code or name
              </label>
              <div className="relative">
                <input
                  id="lib-q"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="e.g. CSC384 or Artificial Intelligence"
                  className="win-input block w-full pr-8"
                />
                {loading ? (
                  <Loader2
                    className="h-4 w-4 animate-spin absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                ) : null}
              </div>
            </div>
          </div>

          {error ? <div className="win-pill-warn p-3 text-xs font-bold">{error}</div> : null}

          {results.length > 0 ? (
            <div className="space-y-3">
              {results.map((entry) => (
                <LibraryEntryCard
                  key={entry.id}
                  entry={entry}
                  actions={
                    <div className="flex items-center gap-2">
                      <Link
                        href={`/library/${entry.university}/${entry.codePrefix.toLowerCase()}`}
                        className="win-btn text-xs px-2.5 py-1"
                      >
                        View
                      </Link>
                      <button
                        type="button"
                        onClick={() => setSelected(entry)}
                        className="win-btn win-btn-primary text-xs px-2.5 py-1"
                      >
                        Use this grading
                      </button>
                    </div>
                  }
                />
              ))}
              {hasMore ? (
                <p className="text-center text-xs text-muted-foreground">
                  Showing first 20 matches. Try typing a more specific course code.
                </p>
              ) : null}
            </div>
          ) : query.trim().length >= 2 && !loading && !error ? (
            <div className="win-well p-6 text-center text-sm text-muted-foreground">
              No shared grading schemes found for &ldquo;{query.trim()}&rdquo;. Add the course and share yours!
            </div>
          ) : (
            <div className="win-well p-6 text-center text-xs text-muted-foreground">
              Type at least 2 characters for a course code (like <span className="font-mono font-bold">CSC384</span>) or 3 characters for a course name.
            </div>
          )}

          <LibraryDisclaimer />
        </div>
      </div>

      {selected ? <UseSchemeDialog entry={selected} onClose={() => setSelected(null)} /> : null}
    </main>
  );
}
