"use client";

import { useEffect, useState } from "react";
import { FolderInput } from "lucide-react";
import { moveGuestCoursesAction } from "@/app/actions/guest";
import { MAX_GUEST_COURSES_PER_MOVE, createBrowserRepository } from "@/lib/browser-repository";
import { loadCourses } from "@/lib/load-courses";
import { accountRepository, type StoredData } from "@/lib/repository";
import { useCoursesStore } from "@/lib/store";
import { WinCloseButton, useEscapeKey } from "./WinChrome";

/** "Not now" is remembered for the rest of this browser session, per account. */
const LATER_KEY = "cm-guest-move-later";

const plural = (n: number) => `${n} course${n === 1 ? "" : "s"}`;

/**
 * After sign-in, offers to move the courses a guest kept in this browser into the account.
 * They leave the browser only once the account has them.
 */
export function MoveGuestCourses() {
  const owner = useCoursesStore((s) => (s.storage === "account" ? s.ownerId : null));
  const ready = useCoursesStore((s) => s.loadStatus === "ready");
  const [found, setFound] = useState<StoredData | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (owner === null || !ready || sessionStorage.getItem(LATER_KEY) === owner) return;
    let cancelled = false;
    void createBrowserRepository(localStorage)
      .load()
      .then((data) => {
        if (!cancelled && data.courses.length > 0) setFound(data);
      });
    return () => {
      cancelled = true;
    };
  }, [owner, ready]);

  const close = () => {
    setFound(null);
    setConfirmDiscard(false);
    setError(null);
  };
  const later = () => {
    if (owner !== null) sessionStorage.setItem(LATER_KEY, owner);
    close();
  };
  useEscapeKey(found !== null && !busy, later);

  if (owner === null || found === null) return null;

  const batch = found.courses.slice(0, MAX_GUEST_COURSES_PER_MOVE);
  const left = found.courses.length - batch.length;

  const move = async () => {
    setBusy(true);
    setError(null);
    try {
      await moveGuestCoursesAction(batch, found.gpaScale);
      const browser = createBrowserRepository(localStorage);
      for (const course of batch) await browser.deleteCourse(course.id);
      close();
      await loadCourses(accountRepository, owner);
    } catch (e) {
      console.error("Moving guest courses failed", e);
      setError("Couldn't move the courses. They're still in this browser; try again.");
    } finally {
      setBusy(false);
    }
  };

  const discard = () => {
    createBrowserRepository(localStorage).clear();
    close();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4" role="presentation">
      <div role="dialog" aria-modal="true" aria-labelledby="move-guest-title" className="win-window w-full max-w-lg">
        <div className="win-titlebar">
          <div className="flex items-center gap-2">
            <FolderInput className="h-4 w-4" aria-hidden="true" />
            <h2 id="move-guest-title" className="font-mono text-xs sm:text-sm">
              MOVE_COURSES.EXE — COURSES IN THIS BROWSER
            </h2>
          </div>
          <WinCloseButton onClick={later} label="Decide later" />
        </div>

        <div className="space-y-4 p-5">
          {confirmDiscard ? (
            <p className="text-sm">
              Delete the {plural(found.courses.length)} kept in this browser? This can&apos;t be undone.
            </p>
          ) : (
            <>
              <p className="text-sm">
                You used Course Manager without an account in this browser. Move{" "}
                {batch.length === found.courses.length ? "its" : "the first"} {plural(batch.length)} into your account?
              </p>
              <ul className="win-well max-h-48 list-disc space-y-1 overflow-y-auto py-3 pl-8 pr-3 text-sm">
                {batch.map((c) => (
                  <li key={c.id}>
                    {c.code ? <span className="font-mono font-bold">{c.code}</span> : null} {c.title}
                  </li>
                ))}
              </ul>
              {left > 0 ? (
                <p className="text-xs text-muted-foreground">The other {plural(left)} will be offered next.</p>
              ) : null}
              <p className="text-xs text-muted-foreground">
                They&apos;re added next to your account&apos;s courses; nothing in your account is replaced.
              </p>
            </>
          )}

          {error ? (
            <p role="alert" className="text-sm font-semibold text-destructive">
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2">
            {confirmDiscard ? (
              <>
                <button type="button" className="win-btn" onClick={() => setConfirmDiscard(false)}>
                  Back
                </button>
                <button type="button" className="win-btn win-btn-danger" onClick={discard}>
                  Delete them
                </button>
              </>
            ) : (
              <>
                <button type="button" className="win-btn" onClick={() => setConfirmDiscard(true)} disabled={busy}>
                  Discard
                </button>
                <button type="button" className="win-btn" onClick={later} disabled={busy}>
                  Not now
                </button>
                <button type="button" className="win-btn win-btn-primary" onClick={move} disabled={busy}>
                  {busy ? "Moving…" : "Move to my account"}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
