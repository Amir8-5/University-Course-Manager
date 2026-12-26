"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Share2, Trash2, Lock } from "lucide-react";
import { SignInButton } from "@clerk/nextjs";
import type { Course } from "@/lib/types";
import { useCoursesStore } from "@/lib/store";
import {
  listMyPublishedForCourseAction,
  publishSchemeAction,
  withdrawSchemeAction,
} from "@/app/actions/library";
import { normalizeCode } from "@/lib/library/code";
import {
  courseTermToSchemeTerm,
  courseToSharedScheme,
  currentSchemeTerm,
  formatSchemeTerm,
  selectableSchemeTerms,
  type MyPublishedScheme,
} from "@/lib/library/types";
import type { UniversityId } from "@/lib/universities";
import { useSavedUniversity } from "@/lib/use-saved-university";
import { SyllabusImportPreview } from "./SyllabusImportPreview";
import { UniversityPicker } from "./UniversityPicker";
import { WinCloseButton, useEscapeKey } from "./WinChrome";

type Props = {
  course: Course;
};

export function ShareGradingDialog({ course }: Props) {
  const storage = useCoursesStore((s) => s.storage);
  const [open, setOpen] = useState(false);
  // Null until changed in the form; until then each follows the course, or the entry already shared.
  const savedUniversity = useSavedUniversity();
  const [pickedUniversity, setUniversity] = useState<UniversityId | null>(null);
  const [typedCode, setCourseCode] = useState<string | null>(null);
  const [pickedTerm, setTerm] = useState<string | null>(null);
  const [typedNote, setNote] = useState<string | null>(null);
  const university = pickedUniversity ?? savedUniversity;
  const courseCode = typedCode ?? course.code;
  const term = pickedTerm ?? courseTermToSchemeTerm(course.term) ?? currentSchemeTerm();
  const [existing, setExisting] = useState<MyPublishedScheme[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const terms = useMemo(() => selectableSchemeTerms(), []);
  const preview = useMemo(() => courseToSharedScheme(course), [course]);
  const normalized = normalizeCode(courseCode);

  const matchForCurrent = useMemo(
    () =>
      existing.find(
        (e) => e.university === university && e.courseCode === normalized && e.term === term,
      ) ?? null,
    [existing, university, normalized, term],
  );
  const note = typedNote ?? matchForCurrent?.note ?? "";

  const close = useCallback(() => {
    setOpen(false);
    setUniversity(null);
    setCourseCode(null);
    setTerm(null);
    setNote(null);
    setError(null);
    setStatusMessage(null);
  }, []);

  useEscapeKey(open, close);

  useEffect(() => {
    if (!open || storage !== "account") return;
    listMyPublishedForCourseAction(course.id)
      .then((list) => setExisting(list))
      .catch(() => setExisting([]));
  }, [open, storage, course.id]);

  const handlePublish = async () => {
    setError(null);
    setStatusMessage(null);
    if (normalized.length < 2) {
      setError("Enter a valid course code (e.g. CSC384H1).");
      return;
    }
    if (!course.title.trim()) {
      setError("Give this course a title before sharing.");
      return;
    }
    setLoading(true);
    try {
      const res = await publishSchemeAction({
        university,
        courseCode: normalized,
        term,
        title: course.title.trim(),
        creditHours: course.creditHours,
        note: note.trim(),
        sourceCourseId: course.id,
        scheme: preview,
      });
      const updatedList = await listMyPublishedForCourseAction(course.id);
      setExisting(updatedList);
      setStatusMessage(
        res.hidden
          ? "Saved, but this entry stays hidden because other students reported it."
          : res.updated
          ? `Updated ${normalized} (${formatSchemeTerm(term)}) in the library.`
          : `Published ${normalized} (${formatSchemeTerm(term)}) to the shared library!`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not publish grading scheme.");
    } finally {
      setLoading(false);
    }
  };

  const handleWithdraw = async () => {
    if (!matchForCurrent) return;
    setError(null);
    setStatusMessage(null);
    setLoading(true);
    try {
      await withdrawSchemeAction(matchForCurrent.id);
      setExisting((prev) => prev.filter((e) => e.id !== matchForCurrent.id));
      setStatusMessage(`Withdrew ${matchForCurrent.courseCode} (${formatSchemeTerm(matchForCurrent.term)}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not withdraw scheme.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="win-btn">
        <Share2 className="h-4 w-4" aria-hidden="true" />
        Share grading…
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
            aria-labelledby="share-grading-title"
            className="win-window w-full max-w-2xl max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="win-titlebar shrink-0">
              <div className="flex items-center gap-2">
                <Share2 className="h-4 w-4" aria-hidden="true" />
                <h2 id="share-grading-title" className="font-mono text-xs sm:text-sm">
                  SHARE_SCHEME.EXE — SHARED LIBRARY
                </h2>
              </div>
              <WinCloseButton onClick={close} label="Close share grading dialog" />
            </div>

            <div className="overflow-y-auto p-5 space-y-4">
              {storage !== "account" ? (
                <div className="win-panel p-5 text-center space-y-3">
                  <Lock className="h-6 w-6 mx-auto text-muted-foreground" aria-hidden="true" />
                  <p className="text-sm font-bold text-foreground">Sign in to share grading schemes</p>
                  <p className="text-xs text-muted-foreground">
                    Publishing is anonymous to other students, but requires an account so you can update or withdraw your entry.
                  </p>
                  <SignInButton mode="modal">
                    <button type="button" className="win-btn win-btn-primary">
                      Sign in
                    </button>
                  </SignInButton>
                </div>
              ) : (
                <>
                  <p className="text-xs text-muted-foreground">
                    Share this course&apos;s grading breakdown anonymously. Your scores, bonus points, pass/fail setting, and identity are <strong>never</strong> shared.
                  </p>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <label htmlFor="share-university" className="block text-xs font-black uppercase text-foreground mb-1">
                        University
                      </label>
                      <UniversityPicker id="share-university" value={university} onChange={setUniversity} />
                    </div>

                    <label className="block">
                      <span className="block text-xs font-black uppercase text-foreground mb-1">
                        Course code
                      </span>
                      <input
                        value={courseCode}
                        onChange={(e) => setCourseCode(e.target.value)}
                        placeholder="e.g. CSC384H1"
                        className="win-input block w-full font-mono"
                      />
                    </label>

                    <label className="block">
                      <span className="block text-xs font-black uppercase text-foreground mb-1">
                        Term
                      </span>
                      <select
                        value={term}
                        onChange={(e) => setTerm(e.target.value)}
                        className="win-input block w-full"
                      >
                        {terms.map((t) => (
                          <option key={t} value={t}>
                            {formatSchemeTerm(t)}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block sm:col-span-2">
                      <span className="block text-xs font-black uppercase text-foreground mb-1">
                        Note (optional, {note.length}/200)
                      </span>
                      <input
                        value={note}
                        maxLength={200}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="e.g. St. George LEC0101, verified against Week 1 syllabus"
                        className="win-input block w-full"
                      />
                      <span className="mt-1 block text-[11px] text-muted-foreground">
                        Your note is public and can show up in search engines. Don&apos;t include verbatim syllabus text, instructor names, or contact details.
                      </span>
                    </label>
                  </div>

                  <SyllabusImportPreview preview={preview} truncated={false} />

                  {error ? (
                    <div className="win-pill-warn p-3 text-xs font-bold">{error}</div>
                  ) : null}
                  {statusMessage ? (
                    <div className="win-panel p-3 text-xs font-bold text-foreground border-l-4 border-l-primary">
                      {statusMessage}
                    </div>
                  ) : null}

                  <p className="text-[11px] text-muted-foreground">
                    By publishing, you confirm this entry contains only factual grading rules (no copied syllabus prose) and agree to make it publicly available for other students to view and copy.
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--win-shadow)]">
                    <div>
                      {matchForCurrent ? (
                        <button
                          type="button"
                          disabled={loading}
                          onClick={handleWithdraw}
                          className="win-btn text-destructive"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                          Withdraw
                        </button>
                      ) : null}
                    </div>

                    <div className="flex items-center gap-2">
                      <button type="button" onClick={close} className="win-btn">
                        Close
                      </button>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={handlePublish}
                        className="win-btn win-btn-primary"
                      >
                        <Share2 className="h-4 w-4" aria-hidden="true" />
                        {loading ? "Saving…" : matchForCurrent ? "Update" : "Publish"}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
