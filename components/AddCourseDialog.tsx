"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, FolderPlus, ChevronDown, ChevronUp, Loader2, Copy, Star } from "lucide-react";
import { SignInButton } from "@clerk/nextjs";
import { recordSchemeCopyAction } from "@/app/actions/library";
import { isCodeQuery } from "@/lib/library/code";
import { detectFromSyllabusFile, detectFromText } from "@/lib/library/detect";
import { formatSchemeTerm, type LibraryEntryDetail, type LibrarySummary } from "@/lib/library/types";
import type { CourseStatus } from "@/lib/types";
import { useCoursesStore } from "@/lib/store";
import { currentDefaultTerm } from "@/lib/terms";
import { useSyllabusParse } from "@/lib/syllabus/use-syllabus-parse";
import { withFreshIds } from "@/lib/syllabus/fresh-ids";
import type { CourseImport } from "@/lib/syllabus/to-course";
import type { UniversityId } from "@/lib/universities";
import { useSavedUniversity } from "@/lib/use-saved-university";
import { CreditHoursInput } from "./CreditHoursInput";
import { SyllabusImportPreview } from "./SyllabusImportPreview";
import { TermPicker } from "./TermPicker";
import { UniversityPicker } from "./UniversityPicker";
import { WinCloseButton, useEscapeKey } from "./WinChrome";
import { WinNumberInput } from "./WinNumberInput";

export function AddCourseDialog() {
  const router = useRouter();
  const addCourse = useCoursesStore((s) => s.addCourse);
  const addCourseFromImport = useCoursesStore((s) => s.addCourseFromImport);
  const importSyllabus = useCoursesStore((s) => s.importSyllabus);
  const updateCourseMeta = useCoursesStore((s) => s.updateCourseMeta);
  const storage = useCoursesStore((s) => s.storage);
  const isGuest = storage === "browser";
  const { parse, loading: parseLoading, error: parseError, setError: setParseError } = useSyllabusParse();

  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<CourseStatus>("in_progress");
  const [title, setTitle] = useState("");
  const [code, setCode] = useState("");
  const [credits, setCredits] = useState("1");
  const [creditsTouched, setCreditsTouched] = useState(false);
  const [term, setTerm] = useState<string | null>(() => currentDefaultTerm());
  const [finalPercent, setFinalPercent] = useState("");

  // Library suggestions
  const savedUniversity = useSavedUniversity();
  const [pickedUniversity, setUniversity] = useState<UniversityId | null>(null);
  const university = pickedUniversity ?? savedUniversity;
  const [suggestions, setSuggestions] = useState<LibrarySummary[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [showAllSuggestions, setShowAllSuggestions] = useState(false);
  const [previewEntry, setPreviewEntry] = useState<LibraryEntryDetail | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  // Optional local syllabus detection
  const [syllabusOpen, setSyllabusOpen] = useState(false);
  const [syllabusFile, setSyllabusFile] = useState<File | null>(null);
  const [syllabusText, setSyllabusText] = useState("");
  const [detectedNote, setDetectedNote] = useState<string | null>(null);
  /** The course added when its syllabus couldn't be read. Saving again updates it instead of adding another. */
  const [keptCourseId, setKeptCourseId] = useState<string | null>(null);

  const reset = useCallback(() => {
    setStatus("in_progress");
    setTitle("");
    setCode("");
    setCredits("1");
    setCreditsTouched(false);
    setTerm(currentDefaultTerm());
    setFinalPercent("");
    setSuggestions([]);
    setShowAllSuggestions(false);
    setPreviewEntry(null);
    setSyllabusOpen(false);
    setSyllabusFile(null);
    setSyllabusText("");
    setDetectedNote(null);
    setKeptCourseId(null);
    setParseError(null);
  }, [setParseError]);

  const close = useCallback(() => {
    reset();
    setOpen(false);
  }, [reset]);

  useEscapeKey(open, close);

  // Library suggestions are for in-progress courses.
  const codeTrimmed = code.trim();
  const titleTrimmed = title.trim();
  const query =
    !open || status !== "in_progress"
      ? ""
      : codeTrimmed.length >= 2 && isCodeQuery(codeTrimmed)
        ? codeTrimmed
        : titleTrimmed.length >= 3
          ? titleTrimmed
          : "";

  useEffect(() => {
    if (!query) return;

    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setSuggestionsLoading(true);
      try {
        const res = await fetch(
          `/api/library/search?u=${encodeURIComponent(university)}&q=${encodeURIComponent(query)}&page=1`,
          { signal: ctrl.signal },
        );
        if (!res.ok) return;
        const data = (await res.json()) as { entries: LibrarySummary[] };
        setSuggestions(data.entries.slice(0, 10));
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") return;
      } finally {
        setSuggestionsLoading(false);
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [university, query]);

  const handleSyllabusFile = async (file: File | null) => {
    setSyllabusFile(file);
    setDetectedNote(null);
    if (!file) return;
    const detected = await detectFromSyllabusFile(file, university);
    const filled: string[] = [];
    if (detected.code && !code.trim()) {
      setCode(detected.code);
      filled.push(detected.code);
    }
    if (detected.title && !title.trim()) {
      setTitle(detected.title);
      filled.push(detected.title);
    }
    if (filled.length > 0) {
      setDetectedNote(`Read ${filled.join(" — ")} from the syllabus`);
    }
  };

  const handleSyllabusText = (text: string) => {
    setSyllabusText(text);
    if (!text.trim()) {
      setDetectedNote(null);
      return;
    }
    const detected = detectFromText(text, university);
    if (detected.code && !code.trim()) {
      setCode(detected.code);
      setDetectedNote(`Read ${detected.code} from the syllabus`);
    }
    if (detected.title && !title.trim()) {
      setTitle(detected.title);
    }
  };

  const openSuggestionPreview = async (entry: LibrarySummary) => {
    setLoadingPreview(true);
    try {
      const res = await fetch(`/api/library/entries/${entry.id}`);
      if (!res.ok) return;
      setPreviewEntry((await res.json()) as LibraryEntryDetail);
    } finally {
      setLoadingPreview(false);
    }
  };

  /** Adds the course with this grading, or fills in the one kept from a failed syllabus read. */
  const addWithGrading = (
    meta: { title: string; code: string; creditHours: number; term: string | null },
    imp: CourseImport,
  ): string | null => {
    if (!keptCourseId) return addCourseFromImport(meta, imp);
    updateCourseMeta(keptCourseId, meta);
    const problem = importSyllabus(keptCourseId, withFreshIds(imp), "replace");
    if (problem) setParseError(problem);
    return problem ? null : keptCourseId;
  };

  const createFromSuggestion = () => {
    if (!previewEntry) return;
    const parsedCredits = parseFloat(credits);
    const finalCredits = creditsTouched && Number.isFinite(parsedCredits)
      ? parsedCredits
      : previewEntry.creditHours;

    const newId = addWithGrading(
      {
        title: title.trim() || previewEntry.title,
        code: code.trim() || previewEntry.courseCode,
        creditHours: finalCredits,
        term,
      },
      previewEntry.scheme,
    );
    if (!newId) return;
    if (!isGuest) {
      recordSchemeCopyAction(previewEntry.id).catch(() => {});
    }
    close();
    router.push(`/course/${newId}`);
  };

  const hasSyllabusToParse = !isGuest && status === "in_progress" && (syllabusFile !== null || syllabusText.trim().length > 0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = parseFloat(credits);
    const creditHours = Number.isFinite(n) ? n : 0;

    if (hasSyllabusToParse) {
      const parsed = syllabusFile
        ? await parse({ kind: "file", file: syllabusFile, pdfMode: "crop", maxPages: 10 })
        : await parse({ kind: "text", text: syllabusText });

      if (parsed) {
        const newId = addWithGrading({ title, code, creditHours, term }, parsed.preview);
        if (!newId) return;
        close();
        router.push(`/course/${newId}`);
        return;
      }

      // If parsing failed (e.g. daily limit), still create the course and let the user retry.
      if (keptCourseId) updateCourseMeta(keptCourseId, { title, code, creditHours, term });
      else setKeptCourseId(addCourse({ title, code, creditHours, status, term, finalPercent: null }));
      return;
    }

    const fp =
      status === "completed"
        ? (() => {
            const v = parseFloat(finalPercent);
            return Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : null;
          })()
        : null;
    if (keptCourseId) updateCourseMeta(keptCourseId, { title, code, creditHours, status, term, finalPercent: fp });
    else addCourse({ title, code, creditHours, status, term, finalPercent: fp });
    close();
  };

  const matches = query ? suggestions : [];
  const visibleSuggestions = showAllSuggestions ? matches : matches.slice(0, 3);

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
            className={`win-window w-full max-h-[90vh] flex flex-col ${previewEntry ? "max-w-2xl" : "max-w-md"}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="win-titlebar shrink-0">
              <div className="flex items-center gap-2">
                <FolderPlus className="h-4 w-4" aria-hidden="true" />
                <h2 id="add-course-title" className="font-mono text-xs sm:text-sm">
                  NEW_COURSE.WIZ — ADD COURSE
                </h2>
              </div>
              <WinCloseButton onClick={close} label="Close add course dialog" />
            </div>

            {previewEntry ? (
              <div className="overflow-y-auto p-5 space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-black text-foreground">
                      {previewEntry.courseCode} — {previewEntry.title}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatSchemeTerm(previewEntry.term)} · {previewEntry.creditHours} credits
                    </p>
                  </div>
                  <button type="button" onClick={() => setPreviewEntry(null)} className="win-btn text-xs">
                    Back
                  </button>
                </div>

                <SyllabusImportPreview preview={previewEntry.scheme} truncated={false} />

                <div className="flex justify-end gap-2 pt-2 border-t border-[var(--win-shadow)]">
                  <button type="button" onClick={() => setPreviewEntry(null)} className="win-btn">
                    Back
                  </button>
                  <button type="button" onClick={createFromSuggestion} className="win-btn win-btn-primary">
                    Create course with this grading
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={submit} className="overflow-y-auto p-5 flex flex-col gap-4">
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

                <div className="space-y-1.5">
                  <label className="block text-xs font-black uppercase tracking-wider text-foreground">
                    Code{" "}
                    <span className="font-semibold text-muted-foreground">(optional)</span>
                    <input
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      className="win-input mt-1 w-full font-mono"
                      placeholder="e.g. CSC384H1"
                    />
                  </label>

                  {status === "in_progress" ? (
                    <UniversityPicker value={university} onChange={setUniversity} compact />
                  ) : null}
                </div>

                {status === "in_progress" && (matches.length > 0 || suggestionsLoading) ? (
                  <div className="win-panel p-3 space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-black uppercase text-foreground">
                      <span>Found in the shared library</span>
                      {suggestionsLoading || loadingPreview ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" aria-hidden="true" />
                      ) : null}
                    </div>
                    <ul className="space-y-1.5">
                      {visibleSuggestions.map((entry) => (
                        <li
                          key={entry.id}
                          className="flex items-center justify-between gap-2 bg-[var(--win-face-alt)] px-2.5 py-1.5 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-foreground truncate">
                              <span className="font-mono">{entry.courseCode}</span> · {entry.title}
                            </p>
                            <p className="text-[11px] text-muted-foreground flex items-center gap-2">
                              <span>{formatSchemeTerm(entry.term)}</span>
                              <span className="inline-flex items-center gap-0.5">
                                <Copy className="h-3 w-3" aria-hidden="true" />
                                {entry.copies}
                              </span>
                              {entry.rating !== null ? (
                                <span className="inline-flex items-center gap-0.5">
                                  <Star className="h-3 w-3" aria-hidden="true" />
                                  {entry.rating.toFixed(1)}
                                </span>
                              ) : null}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => openSuggestionPreview(entry)}
                            className="win-btn win-btn-primary text-[11px] px-2 py-1 shrink-0"
                          >
                            Preview
                          </button>
                        </li>
                      ))}
                    </ul>
                    {matches.length > 3 ? (
                      <button
                        type="button"
                        onClick={() => setShowAllSuggestions((v) => !v)}
                        className="text-[11px] font-bold underline text-primary cursor-pointer"
                      >
                        {showAllSuggestions ? "Show fewer" : `Show more (${matches.length})`}
                      </button>
                    ) : null}
                  </div>
                ) : null}

                {status === "in_progress" ? (
                  <div className="win-panel">
                    <button
                      type="button"
                      onClick={() => setSyllabusOpen((v) => !v)}
                      className="flex w-full items-center justify-between px-3 py-2 text-xs font-black uppercase text-foreground cursor-pointer"
                    >
                      <span>Syllabus (optional)</span>
                      {syllabusOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    </button>
                    {syllabusOpen ? (
                      <div className="border-t border-[var(--win-shadow)] p-3 space-y-2.5 text-xs">
                        <p className="text-[11px] text-muted-foreground">
                          We read the course code and title locally to check the shared library before any AI parse is spent.
                        </p>
                        <input
                          type="file"
                          accept=".pdf,.doc,.docx,.txt,.ppt,.pptx,.html,.htm,.png,.jpg,.jpeg,.gif,.webp"
                          onChange={(e) => void handleSyllabusFile(e.target.files?.[0] ?? null)}
                          className="block w-full text-xs"
                        />
                        <textarea
                          rows={2}
                          value={syllabusText}
                          onChange={(e) => handleSyllabusText(e.target.value)}
                          placeholder="Or paste the first few lines of your syllabus…"
                          className="win-input block w-full font-mono text-xs"
                        />
                        {detectedNote ? (
                          <p className="font-bold text-primary">{detectedNote}</p>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}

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
                    onChange={(v) => {
                      setCredits(v);
                      setCreditsTouched(true);
                    }}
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

                {parseError ? (
                  <p className="win-pill-danger px-3 py-2 text-xs font-bold" role="alert">
                    {parseError}{" "}
                    {keptCourseId ? "Your course was added. Save to try again, or do it later from the course page." : ""}
                  </p>
                ) : null}

                <div className="mt-2 flex flex-wrap justify-end gap-2.5 border-t-2 border-[var(--win-shadow)] pt-4">
                  <button type="button" onClick={close} className="win-btn">
                    Cancel
                  </button>
                  {isGuest && (syllabusFile || syllabusText.trim()) ? (
                    <SignInButton mode="modal">
                      <button type="button" className="win-btn">
                        Sign in to read a syllabus
                      </button>
                    </SignInButton>
                  ) : null}
                  <button type="submit" disabled={parseLoading} className="win-btn win-btn-primary">
                    {parseLoading
                      ? "Reading syllabus…"
                      : hasSyllabusToParse
                        ? "Save and read syllabus"
                        : "Save"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
