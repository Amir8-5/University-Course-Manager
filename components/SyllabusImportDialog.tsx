"use client";

import { useCallback, useState } from "react";
import { useCoursesStore } from "@/lib/store";
import { SignInButton } from "@clerk/nextjs";
import { FileUp, Lock, Sparkles, Star } from "lucide-react";
import dynamic from "next/dynamic";
import { rateSchemeAction } from "@/app/actions/library";
import { codePrefix, isCodeQuery } from "@/lib/library/code";
import { detectFromSyllabusFile, detectFromText } from "@/lib/library/detect";
import { formatSchemeTerm, type LibrarySummary } from "@/lib/library/types";
import type { CourseImport } from "@/lib/syllabus/to-course";
import { useSyllabusParse } from "@/lib/syllabus/use-syllabus-parse";
import { loadSavedUniversity } from "@/lib/universities";
import { WinCloseButton, useEscapeKey } from "./WinChrome";
import { WinNumberInput } from "./WinNumberInput";
import { SyllabusImportPreview } from "./SyllabusImportPreview";
import { LibraryTab } from "./LibraryTab";

const PdfPageSelector = dynamic(() => import("./PdfPageSelector").then((m) => m.PdfPageSelector), { ssr: false });

type Props = {
  courseId: string;
  existingItemCount: number;
};

export function SyllabusImportDialog({ courseId, existingItemCount }: Props) {
  const courseCode = useCoursesStore((s) => s.courses.find((c) => c.id === courseId)?.code ?? "");
  const importSyllabus = useCoursesStore((s) => s.importSyllabus);
  const storage = useCoursesStore((s) => s.storage);
  const isGuest = storage === "browser";
  const { parse, loading, error, setError } = useSyllabusParse();

  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"file" | "text" | "library">(isGuest ? "library" : "text");
  const [pastedText, setPastedText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<CourseImport | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [mode, setMode] = useState<"append" | "replace">("append");
  const [maxPages, setMaxPages] = useState<number>(10);
  const [pdfMode, setPdfMode] = useState<"crop" | "select">("crop");
  const [selectedPages, setSelectedPages] = useState<number[]>([]);

  // Pre-parse library check state (asked at most once per dialog open).
  const [checkedLibraryOnce, setCheckedLibraryOnce] = useState(false);
  const [preParseMatches, setPreParseMatches] = useState<LibrarySummary[] | null>(null);
  const [preParseQuery, setPreParseQuery] = useState<string>("");

  // One-time rating prompt after copying from the library while signed in.
  const [ratingPromptId, setRatingPromptId] = useState<string | null>(null);
  const [ratingSaved, setRatingSaved] = useState(false);
  const [ratingError, setRatingError] = useState<string | null>(null);

  const reset = useCallback(() => {
    setPastedText("");
    setFile(null);
    setError(null);
    setPreview(null);
    setTruncated(false);
    setApplyError(null);
    setMode("append");
    setTab(isGuest ? "library" : "text");
    setPdfMode("crop");
    setSelectedPages([]);
    setCheckedLibraryOnce(false);
    setPreParseMatches(null);
    setPreParseQuery("");
  }, [isGuest, setError]);

  const close = useCallback(() => {
    reset();
    setOpen(false);
  }, [reset]);

  useEscapeKey(open, close);

  const runParse = async () => {
    setError(null);
    setPreview(null);
    setApplyError(null);
    setPreParseMatches(null);

    const res =
      tab === "file"
        ? file
          ? await parse({ kind: "file", file, pdfMode, maxPages, selectedPages })
          : (setError("Choose a file."), null)
        : await parse({ kind: "text", text: pastedText });

    if (res) {
      setPreview(res.preview);
      setTruncated(res.truncated);
    }
  };

  const handleParseClick = async () => {
    if (tab === "file" && !file) {
      setError("Choose a file.");
      return;
    }
    if (tab === "text" && !pastedText.trim()) {
      setError("Paste syllabus text.");
      return;
    }

    if (!checkedLibraryOnce) {
      setCheckedLibraryOnce(true);
      const uni = loadSavedUniversity();
      let candidate = courseCode.trim();
      if (!candidate) {
        if (tab === "file" && file) {
          const detected = await detectFromSyllabusFile(file, uni);
          candidate = detected.code ?? "";
        } else if (tab === "text") {
          const detected = detectFromText(pastedText, uni);
          candidate = detected.code ?? "";
        }
      }
      const q = candidate ? codePrefix(candidate, uni) : "";
      if (q.length >= 2 && isCodeQuery(q)) {
        try {
          const res = await fetch(`/api/library/search?u=${encodeURIComponent(uni)}&q=${encodeURIComponent(q)}&page=1`);
          if (res.ok) {
            const data = (await res.json()) as { entries: LibrarySummary[] };
            if (data.entries.length > 0) {
              setPreParseMatches(data.entries.slice(0, 3));
              setPreParseQuery(q);
              return;
            }
          }
        } catch {
          // Fall through to normal parse on lookup error
        }
      }
    }

    await runParse();
  };

  const nothingFound = preview !== null && preview.items.length === 0 && preview.categories.length === 0;

  const apply = () => {
    if (!preview || nothingFound) return;
    if (
      mode === "replace" &&
      existingItemCount > 0 &&
      !window.confirm(
        `Replace the course's ${existingItemCount} item(s), and its categories and grading rules, with the syllabus's?`,
      )
    ) {
      return;
    }
    const problem = importSyllabus(courseId, preview, mode);
    if (problem) {
      setApplyError(problem);
      return;
    }
    close();
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setTab(isGuest ? "library" : "text");
          setOpen(true);
        }}
        className="win-btn win-btn-accent"
      >
        <FileUp className="h-4 w-4" aria-hidden="true" />
        Import from syllabus
      </button>

      {ratingPromptId && !ratingSaved ? (
        <div className="win-panel inline-flex flex-wrap items-center gap-2 px-3 py-1.5 text-xs">
          <span className="font-bold text-foreground">How well did the shared grading match your syllabus?</span>
          <div className="inline-flex items-center gap-0.5">
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                onClick={() => {
                  setRatingError(null);
                  rateSchemeAction(ratingPromptId, star)
                    .then((res) => (res.ok ? setRatingSaved(true) : setRatingError(res.error)))
                    .catch(() => setRatingError("Could not save your rating. Try again."));
                }}
                className="cursor-pointer p-0.5"
                aria-label={`Rate ${star} stars`}
              >
                <Star className="h-4 w-4 text-muted-foreground hover:fill-primary hover:text-primary" />
              </button>
            ))}
          </div>
          {ratingError ? (
            <span className="font-bold text-destructive" role="alert">
              {ratingError}
            </span>
          ) : null}
          <button type="button" onClick={() => setRatingPromptId(null)} className="text-[11px] underline text-muted-foreground cursor-pointer">
            Dismiss
          </button>
        </div>
      ) : null}

      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          role="presentation"
          onClick={close}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="syllabus-import-title"
            className="win-window flex max-h-[90vh] w-full max-w-2xl flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="win-titlebar shrink-0">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                <h2 id="syllabus-import-title" className="font-mono text-xs sm:text-sm">
                  SYLLABUS_PARSER.EXE — IMPORT GRADING
                </h2>
              </div>
              <div className="flex items-center gap-1.5">
                {!isGuest ? (
                  <button
                    type="button"
                    className="win-ctrl-btn opacity-60 hover:opacity-100"
                    onClick={() => {
                      const token = window.prompt("Enter admin token to bypass limits:");
                      if (token !== null) {
                        if (token.trim()) {
                          localStorage.setItem("admin-token", token.trim());
                          alert("Admin token saved.");
                        } else {
                          localStorage.removeItem("admin-token");
                          alert("Admin token removed.");
                        }
                      }
                    }}
                    title="Admin Access"
                    aria-label="Admin access token"
                  >
                    <Lock className="h-3 w-3" aria-hidden="true" />
                  </button>
                ) : null}
                <WinCloseButton onClick={close} label="Close syllabus import dialog" />
              </div>
            </div>

            <div className="overflow-y-auto p-5 space-y-4">
              {tab !== "library" ? (
                <p className="text-xs font-mono uppercase text-muted-foreground">
                  Two new syllabi a day. One someone already parsed is free.
                </p>
              ) : null}

              {/* Accessible Tabs */}
              <div className="inline-flex flex-wrap gap-1 border-b-2 border-[var(--win-dark)] w-full pb-2" role="tablist" aria-label="Import source">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "library"}
                  onClick={() => setTab("library")}
                  className={`win-btn ${tab === "library" ? "win-btn-primary" : ""}`}
                >
                  From library
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "text"}
                  onClick={() => setTab("text")}
                  className={`win-btn ${tab === "text" ? "win-btn-primary" : ""}`}
                >
                  Paste text
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "file"}
                  onClick={() => setTab("file")}
                  className={`win-btn ${tab === "file" ? "win-btn-primary" : ""}`}
                >
                  Upload file
                </button>
              </div>

              {tab === "library" ? (
                <LibraryTab
                  courseId={courseId}
                  initialCode={courseCode}
                  existingItemCount={existingItemCount}
                  onApplied={(copiedSchemeId) => {
                    if (!isGuest) {
                      setRatingPromptId(copiedSchemeId);
                      setRatingSaved(false);
                    }
                    close();
                  }}
                />
              ) : isGuest ? (
                <div className="win-panel p-5 text-center space-y-3">
                  <Lock className="h-6 w-6 mx-auto text-muted-foreground" aria-hidden="true" />
                  <p className="text-sm font-bold text-foreground">Sign in to import a syllabus</p>
                  <p className="text-xs text-muted-foreground">
                    Syllabus parsing requires an account. You can still browse and copy schemes from the{" "}
                    <button type="button" onClick={() => setTab("library")} className="underline font-bold text-primary cursor-pointer">
                      From library
                    </button>{" "}
                    tab for free.
                  </p>
                  <SignInButton mode="modal">
                    <button type="button" className="win-btn win-btn-primary">
                      Sign in
                    </button>
                  </SignInButton>
                </div>
              ) : (
                <>
                  {tab === "text" ? (
                    <label className="block text-xs font-black uppercase tracking-wider text-foreground">
                      Syllabus text
                      <textarea
                        value={pastedText}
                        onChange={(e) => {
                          setPastedText(e.target.value);
                          setError(null);
                        }}
                        rows={8}
                        className="win-input mt-1.5 w-full font-mono text-sm"
                        placeholder="Paste the grading policy section…"
                      />
                    </label>
                  ) : (
                    <div className="space-y-4">
                      <label className="block text-xs font-black uppercase tracking-wider text-foreground">
                        File (PDF, Word, PowerPoint, HTML, text, or images)
                        <input
                          type="file"
                          accept=".pdf,.doc,.docx,.txt,.ppt,.pptx,.html,.htm,.png,.jpg,.jpeg,.gif,.webp"
                          onChange={(e) => {
                            setFile(e.target.files?.[0] ?? null);
                            setError(null);
                            setSelectedPages([]);
                          }}
                          className="mt-2 block w-full cursor-pointer text-sm font-semibold text-foreground file:mr-3 file:cursor-pointer file:border-2 file:border-[var(--win-dark)] file:bg-[var(--win-face)] file:px-3 file:py-1.5 file:text-xs file:font-black file:uppercase file:text-foreground hover:file:bg-accent hover:file:text-accent-foreground"
                        />
                      </label>
                      {file && file.name.toLowerCase().endsWith(".pdf") && (
                        <div className="win-panel space-y-4 p-4">
                          <fieldset className="space-y-2">
                            <legend className="text-xs font-black uppercase tracking-wider text-foreground mb-2">
                              PDF scanning mode
                            </legend>
                            <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
                              <input
                                type="radio"
                                name="pdf-mode"
                                checked={pdfMode === "crop"}
                                onChange={() => setPdfMode("crop")}
                                className="win-radio"
                              />
                              <span>Scan the first few pages</span>
                            </label>
                            <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
                              <input
                                type="radio"
                                name="pdf-mode"
                                checked={pdfMode === "select"}
                                onChange={() => setPdfMode("select")}
                                className="win-radio"
                              />
                              <span>Manually select pages</span>
                            </label>
                          </fieldset>

                          {pdfMode === "crop" ? (
                            <label className="block border-t border-[var(--win-shadow)] pt-3 text-xs font-black uppercase tracking-wider text-foreground">
                              Max pages to scan
                              <WinNumberInput
                                min={1}
                                max={100}
                                step={1}
                                value={maxPages}
                                onValueChange={(v) => {
                                  setMaxPages(parseInt(v) || 10);
                                  setError(null);
                                }}
                                aria-label="Max pages to scan"
                                className="mt-1 flex w-28"
                              />
                              <p className="mt-1 normal-case text-xs font-normal text-muted-foreground">
                                Choose how many pages are uploaded to keep the size small.
                              </p>
                            </label>
                          ) : (
                            <div className="border-t border-[var(--win-shadow)] pt-3">
                              <PdfPageSelector
                                file={file}
                                selectedPages={selectedPages}
                                onChange={setSelectedPages}
                                maxSelectablePages={15}
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {preParseMatches ? (
                    <div className="win-panel p-4 space-y-3 border-l-4 border-l-primary">
                      <p className="text-xs font-bold text-foreground">
                        {preParseMatches.length} shared grading scheme{preParseMatches.length === 1 ? "" : "s"} for{" "}
                        <span className="font-mono">{preParseQuery}</span>. Use one instead of reading the syllabus?
                      </p>
                      <ul className="space-y-1.5 text-xs">
                        {preParseMatches.map((m) => (
                          <li key={m.id} className="flex items-center justify-between gap-2 bg-[var(--win-face-alt)] px-2.5 py-1.5">
                            <span className="truncate">
                              <span className="font-mono font-bold">{m.courseCode}</span> · {m.title} ({formatSchemeTerm(m.term)})
                            </span>
                            <button
                              type="button"
                              onClick={() => setTab("library")}
                              className="win-btn win-btn-primary text-[11px] px-2 py-0.5 shrink-0"
                            >
                              Open in library
                            </button>
                          </li>
                        ))}
                      </ul>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" onClick={() => setTab("library")} className="win-btn win-btn-primary text-xs">
                          Browse matches
                        </button>
                        <button type="button" disabled={loading} onClick={() => void runParse()} className="win-btn text-xs">
                          Read the syllabus anyway
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {error ? (
                    <p className="win-pill-danger px-3 py-2 text-sm font-bold" role="alert">
                      {error}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => void handleParseClick()}
                      className="win-btn win-btn-primary"
                    >
                      {loading ? "Parsing…" : "Parse syllabus"}
                    </button>
                    <button type="button" onClick={close} className="win-btn">
                      Cancel
                    </button>
                  </div>

                  {nothingFound ? (
                    <p className="win-well p-4 text-sm text-muted-foreground">
                      No graded items were extracted. Try a clearer grading section, another format, or
                      paste more text.
                    </p>
                  ) : null}

                  {preview && !nothingFound ? (
                    <div className="border-t-2 border-[var(--win-dark)] pt-4 space-y-4">
                      <SyllabusImportPreview preview={preview} truncated={truncated} />

                      <fieldset className="space-y-2">
                        <legend className="text-xs font-black uppercase tracking-wider text-foreground">
                          Import mode
                        </legend>
                        <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
                          <input
                            type="radio"
                            name="import-mode"
                            checked={mode === "append"}
                            onChange={() => setMode("append")}
                            className="win-radio"
                          />
                          <span>
                            Add to the current grading (it keeps its own final-exam rule and weightings, if set)
                          </span>
                        </label>
                        <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
                          <input
                            type="radio"
                            name="import-mode"
                            checked={mode === "replace"}
                            onChange={() => setMode("replace")}
                            className="win-radio"
                          />
                          <span>Replace the current grading</span>
                        </label>
                      </fieldset>

                      {applyError ? (
                        <p className="win-pill-danger px-3 py-2 text-sm font-bold" role="alert">
                          {applyError}
                        </p>
                      ) : null}

                      <button type="button" onClick={apply} className="win-btn win-btn-primary">
                        Apply to course
                      </button>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
