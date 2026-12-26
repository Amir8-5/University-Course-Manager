"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Loader2 } from "lucide-react";
import { SignInButton, useAuth } from "@clerk/nextjs";
import { recordSchemeCopyAction } from "@/app/actions/library";
import { useCoursesStore } from "@/lib/store";
import { currentDefaultTerm } from "@/lib/terms";
import { withFreshIds } from "@/lib/syllabus/fresh-ids";
import { formatSchemeTerm, type LibraryEntryDetail, type LibrarySummary } from "@/lib/library/types";
import { SyllabusImportPreview } from "./SyllabusImportPreview";
import { WinCloseButton, useEscapeKey } from "./WinChrome";

type Props = {
  entry: LibrarySummary;
  initialDetail?: LibraryEntryDetail;
  onClose: () => void;
};

export function UseSchemeDialog({ entry, initialDetail, onClose }: Props) {
  const router = useRouter();
  const { isSignedIn } = useAuth();
  const courses = useCoursesStore((s) => s.courses);
  const storage = useCoursesStore((s) => s.storage);
  const addCourseFromImport = useCoursesStore((s) => s.addCourseFromImport);
  const importSyllabus = useCoursesStore((s) => s.importSyllabus);

  const [detail, setDetail] = useState<LibraryEntryDetail | null>(initialDetail ?? null);
  const [loading, setLoading] = useState(!initialDetail);
  const [error, setError] = useState<string | null>(null);
  const [target, setTarget] = useState<"new" | "existing">("new");
  const [existingCourseId, setExistingCourseId] = useState("");
  const [importMode, setImportMode] = useState<"replace" | "append">("replace");
  const [applying, setApplying] = useState(false);

  const inProgress = courses.filter((c) => c.status === "in_progress" || c.status === "planned");

  const close = useCallback(() => {
    if (!applying) onClose();
  }, [applying, onClose]);

  useEscapeKey(true, close);

  useEffect(() => {
    if (initialDetail) return;
    const ctrl = new AbortController();
    fetch(`/api/library/entries/${entry.id}`, { signal: ctrl.signal })
      .then((res) => {
        if (!res.ok) throw new Error("Could not load scheme details.");
        return res.json() as Promise<LibraryEntryDetail>;
      })
      .then((data) => {
        setDetail(data);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError("Could not load this grading scheme.");
        setLoading(false);
      });
    return () => ctrl.abort();
  }, [entry.id, initialDetail]);

  const isGuest = storage === "browser";
  const hasWorkspace = Boolean(isSignedIn) || isGuest;

  const continueAsGuest = async () => {
    try {
      const res = await fetch("/api/guest", { method: "POST" });
      if (!res.ok) throw new Error("Could not start guest mode.");
    } catch {
      // Fallback: set non-httpOnly cookie hint if route fails
      document.cookie = "cm_guest=1; path=/; max-age=31536000; samesite=lax";
    }
    router.push(`/?copy=${entry.id}`);
    router.refresh();
  };

  const apply = async () => {
    if (!detail) return;
    setError(null);
    setApplying(true);
    try {
      const fresh = withFreshIds(detail.scheme);
      let destCourseId: string;

      if (target === "new") {
        destCourseId = addCourseFromImport(
          {
            title: detail.title,
            code: detail.courseCode,
            creditHours: detail.creditHours,
            term: formatSchemeTerm(detail.term) || currentDefaultTerm(),
          },
          fresh,
        );
      } else {
        if (!existingCourseId) {
          setError("Choose a course to update.");
          setApplying(false);
          return;
        }
        const problem = importSyllabus(existingCourseId, fresh, importMode);
        if (problem) {
          setError(problem);
          setApplying(false);
          return;
        }
        destCourseId = existingCourseId;
      }

      if (isSignedIn) {
        recordSchemeCopyAction(entry.id).catch(() => {});
      }

      onClose();
      router.push(`/course/${destCourseId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not copy grading scheme.");
      setApplying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      role="presentation"
      onClick={close}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="use-scheme-title"
        className="win-window w-full max-w-2xl max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="win-titlebar shrink-0">
          <div className="flex items-center gap-2">
            <Download className="h-4 w-4" aria-hidden="true" />
            <h2 id="use-scheme-title" className="font-mono text-xs sm:text-sm">
              USE_SCHEME.EXE — {entry.courseCode}
            </h2>
          </div>
          <WinCloseButton onClick={close} label="Close dialog" />
        </div>

        <div className="overflow-y-auto p-5 space-y-4">
          <div>
            <p className="text-base font-black text-foreground">
              {entry.courseCode} — {entry.title}
            </p>
            <p className="text-xs text-muted-foreground">
              {formatSchemeTerm(entry.term)} · {entry.creditHours} credits
            </p>
          </div>

          {loading ? (
            <div className="win-panel p-6 flex items-center justify-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Loading grading breakdown…
            </div>
          ) : detail ? (
            <SyllabusImportPreview preview={detail.scheme} truncated={false} />
          ) : null}

          {error ? <div className="win-pill-warn p-3 text-xs font-bold">{error}</div> : null}

          {!hasWorkspace ? (
            <div className="win-panel p-4 space-y-3">
              <p className="text-xs font-bold text-foreground">
                Sign in or continue without an account to use this grading scheme.
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={continueAsGuest} className="win-btn win-btn-primary">
                  Continue without an account
                </button>
                <SignInButton
                  mode="modal"
                  forceRedirectUrl={`/?copy=${entry.id}`}
                >
                  <button type="button" className="win-btn">
                    Sign in
                  </button>
                </SignInButton>
              </div>
            </div>
          ) : (
            <div className="space-y-3 pt-2 border-t border-[var(--win-shadow)]">
              <div className="flex flex-wrap gap-4 text-xs font-bold">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="use-target"
                    checked={target === "new"}
                    onChange={() => setTarget("new")}
                    className="win-radio"
                  />
                  Add as a new course
                </label>
                {inProgress.length > 0 ? (
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="use-target"
                      checked={target === "existing"}
                      onChange={() => {
                        setTarget("existing");
                        if (!existingCourseId) setExistingCourseId(inProgress[0].id);
                      }}
                      className="win-radio"
                    />
                    Add to a course I have
                  </label>
                ) : null}
              </div>

              {target === "existing" && inProgress.length > 0 ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  <select
                    value={existingCourseId}
                    onChange={(e) => setExistingCourseId(e.target.value)}
                    className="win-input text-xs"
                  >
                    {inProgress.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code ? `${c.code} — ` : ""}
                        {c.title}
                      </option>
                    ))}
                  </select>
                  <select
                    value={importMode}
                    onChange={(e) => setImportMode(e.target.value as "replace" | "append")}
                    className="win-input text-xs"
                  >
                    <option value="replace">Replace grading &amp; items</option>
                    <option value="append">Append to existing items</option>
                  </select>
                </div>
              ) : null}

              <div className="flex justify-end gap-2">
                <button type="button" onClick={close} className="win-btn">
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={loading || !detail || applying}
                  onClick={apply}
                  className="win-btn win-btn-primary"
                >
                  {applying ? "Copying…" : "Use this grading"}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
