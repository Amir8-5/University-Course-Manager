"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { CalendarSync, Check, Copy, Download, Link2, RefreshCw, Upload } from "lucide-react";
import {
  fetchRemoteIcsAction,
  getOrCreateCalendarTokenAction,
  rotateCalendarTokenAction,
} from "@/app/actions/calendar";
import { buildIcsCalendar, parseIcsEvents, type ParsedIcsEvent } from "@/lib/calendar-ics";
import { useCoursesStore } from "@/lib/store";
import { useTasksStore } from "@/lib/task-store";
import { WinCloseButton, useEscapeKey } from "./WinChrome";

type SyncTab = "export" | "import";
type ImportTarget = "task" | "grade_item";

type ImportRow = {
  event: ParsedIcsEvent;
  selected: boolean;
  courseId: string;
  target: ImportTarget;
};

type Props = {
  defaultOpen?: boolean;
  defaultTab?: SyncTab;
};

export function CalendarSyncDialog({ defaultOpen = false, defaultTab = "export" }: Props) {
  const courses = useCoursesStore((s) => s.courses);
  const storage = useCoursesStore((s) => s.storage);
  const addImportedGradeItem = useCoursesStore((s) => s.addImportedGradeItem);
  const tasks = useTasksStore((s) => s.tasks);
  const addTask = useTasksStore((s) => s.addTask);

  const [open, setOpen] = useState(defaultOpen);
  const [tab, setTab] = useState<SyncTab>(defaultTab);

  // Live subscription feed state
  const [token, setToken] = useState<string | null>(null);
  const [tokenLoading, setTokenLoading] = useState(false);
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [rotating, setRotating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [downloadNote, setDownloadNote] = useState<string | null>(null);

  // Import state
  const [remoteUrl, setRemoteUrl] = useState("");
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const close = useCallback(() => setOpen(false), []);
  useEscapeKey(open, close);

  const activeCourses = useMemo(
    () => courses.filter((c) => c.status === "in_progress"),
    [courses],
  );
  const activeCourseIds = useMemo(
    () => new Set(activeCourses.map((c) => c.id)),
    [activeCourses],
  );

  const isAccount = storage === "account";
  const feedUrl =
    token && typeof window !== "undefined" ? `${window.location.origin}/api/calendar/${token}` : "";

  useEffect(() => {
    if (!open || tab !== "export" || !isAccount || token !== null || tokenLoading) return;
    let cancelled = false;
    setTokenLoading(true);
    setTokenError(null);
    getOrCreateCalendarTokenAction()
      .then((value) => {
        if (!cancelled) setToken(value);
      })
      .catch(() => {
        if (!cancelled) setTokenError("Could not load your live calendar link.");
      })
      .finally(() => {
        if (!cancelled) setTokenLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, tab, isAccount, token, tokenLoading]);

  const handleOpen = () => {
    setDownloadNote(null);
    setImportError(null);
    setImportSuccess(null);
    setCopied(false);
    setOpen(true);
  };

  const handleDownloadIcs = () => {
    const ics = buildIcsCalendar(courses, tasks);
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "course-manager-deadlines.ics";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    const count =
      courses
        .filter((c) => c.status === "in_progress")
        .reduce((sum, c) => sum + c.items.filter((i) => i.dueDate !== null).length, 0) +
      tasks.filter((t) => t.dueDate !== null).length;
    setDownloadNote(`Downloaded ${count} dated ${count === 1 ? "item" : "items"}.`);
  };

  const handleCopyFeedUrl = async () => {
    if (!feedUrl) return;
    try {
      await navigator.clipboard.writeText(feedUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setTokenError("Could not copy automatically. Select the URL and copy it manually.");
    }
  };

  const handleRotateToken = async () => {
    if (
      !window.confirm(
        "Regenerate your live calendar link? Any calendar app subscribed to the old link will stop updating.",
      )
    ) {
      return;
    }
    setRotating(true);
    setTokenError(null);
    setCopied(false);
    try {
      const next = await rotateCalendarTokenAction();
      setToken(next);
    } catch {
      setTokenError("Could not regenerate your calendar link.");
    } finally {
      setRotating(false);
    }
  };

  const loadIcsText = (text: string) => {
    setImportError(null);
    setImportSuccess(null);
    const parsed = parseIcsEvents(text, courses, tasks);
    if (parsed.length === 0) {
      setRows([]);
      setImportError("No dated calendar events were found in that file.");
      return;
    }
    setRows(
      parsed.map((event) => {
        const courseId =
          event.matchedCourseId && activeCourseIds.has(event.matchedCourseId)
            ? event.matchedCourseId
            : "";
        return {
          event,
          selected: !event.alreadyExists,
          courseId,
          target: "task",
        };
      }),
    );
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      loadIcsText(text);
    } catch {
      setImportError("Could not read that .ics file.");
    } finally {
      e.target.value = "";
    }
  };

  const handleFetchUrl = async (e: FormEvent) => {
    e.preventDefault();
    if (!remoteUrl.trim()) return;
    setFetchingUrl(true);
    setImportError(null);
    setImportSuccess(null);
    try {
      const result = await fetchRemoteIcsAction(remoteUrl);
      if ("error" in result) {
        setImportError(result.error);
        setRows([]);
      } else {
        loadIcsText(result.text);
      }
    } catch {
      setImportError("Could not fetch that calendar URL.");
      setRows([]);
    } finally {
      setFetchingUrl(false);
    }
  };

  const updateRow = (index: number, patch: Partial<ImportRow>) => {
    setRows((prev) =>
      prev.map((row, i) => {
        if (i !== index) return row;
        const next = { ...row, ...patch };
        if (!next.courseId) next.target = "task";
        return next;
      }),
    );
  };

  const selectedCount = rows.filter((r) => r.selected).length;

  const handleImportSelected = () => {
    const chosen = rows.filter((r) => r.selected);
    if (chosen.length === 0) return;

    for (const row of chosen) {
      if (row.target === "grade_item" && row.courseId) {
        addImportedGradeItem(row.courseId, {
          name: row.event.summary,
          dueDate: row.event.dueDate,
        });
      } else {
        addTask({
          title: row.event.summary,
          courseId: row.courseId || null,
          dueDate: row.event.dueDate,
          notes: row.event.description,
        });
      }
    }

    setImportSuccess(
      `Imported ${chosen.length} ${chosen.length === 1 ? "event" : "events"} into your workspace.`,
    );
    setRows([]);
  };

  return (
    <>
      <button type="button" onClick={handleOpen} className="win-btn px-2.5 py-1 text-xs">
        <CalendarSync className="h-3.5 w-3.5" aria-hidden="true" />
        Calendar Sync
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          role="presentation"
          onClick={close}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="calendar-sync-title"
            className="win-window flex max-h-[90vh] w-full max-w-2xl flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="win-titlebar shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <CalendarSync className="h-4 w-4 shrink-0" aria-hidden="true" />
                <h2 id="calendar-sync-title" className="truncate font-mono text-xs sm:text-sm">
                  CALENDAR_SYNC.EXE — ICS FEED &amp; IMPORT
                </h2>
              </div>
              <WinCloseButton onClick={close} label="Close calendar sync dialog" />
            </div>

            <div className="flex items-center gap-1.5 border-b-2 border-[var(--win-dark)] bg-[var(--win-face-alt)] px-4 py-2">
              <button
                type="button"
                aria-pressed={tab === "export"}
                onClick={() => setTab("export")}
                className={`win-btn px-3 py-1 text-xs ${tab === "export" ? "win-btn-primary" : ""}`}
              >
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                Export &amp; Live Feed
              </button>
              <button
                type="button"
                aria-pressed={tab === "import"}
                onClick={() => setTab("import")}
                className={`win-btn px-3 py-1 text-xs ${tab === "import" ? "win-btn-primary" : ""}`}
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Import (.ics / LMS)
              </button>
            </div>

            <div className="overflow-y-auto p-5 space-y-4">
              {tab === "export" ? (
                <>
                  <div className="win-panel p-4 space-y-3">
                    <div>
                      <h3 className="text-xs font-black uppercase tracking-wider text-foreground">
                        One-Time Download
                      </h3>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Export all active course deadlines and dated tasks as a standard .ics file
                        for Google Calendar, Apple Calendar, or Outlook.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleDownloadIcs}
                        className="win-btn win-btn-primary text-xs"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        Download all deadlines (.ics)
                      </button>
                      {downloadNote ? (
                        <span className="font-mono text-xs font-bold text-foreground">
                          {downloadNote}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="win-panel p-4 space-y-3">
                    <div>
                      <h3 className="text-xs font-black uppercase tracking-wider text-foreground">
                        Live Subscription URL
                      </h3>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Subscribe in Google Calendar, Apple Calendar, or Outlook so deadlines update
                        automatically whenever you change them here.
                      </p>
                    </div>

                    {isAccount ? (
                      <div className="space-y-2.5">
                        {tokenLoading ? (
                          <p className="font-mono text-xs font-bold text-muted-foreground">
                            Loading subscription link...
                          </p>
                        ) : (
                          <>
                            <input
                              type="text"
                              readOnly
                              value={feedUrl}
                              aria-label="Live calendar subscription URL"
                              onFocus={(e) => e.currentTarget.select()}
                              className="win-input w-full font-mono text-xs"
                            />
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={handleCopyFeedUrl}
                                disabled={!feedUrl}
                                className="win-btn text-xs"
                              >
                                {copied ? (
                                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                                {copied ? "Copied!" : "Copy link"}
                              </button>
                              <button
                                type="button"
                                onClick={handleRotateToken}
                                disabled={rotating}
                                className="win-btn text-xs"
                              >
                                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                                {rotating ? "Regenerating..." : "Regenerate link"}
                              </button>
                            </div>
                          </>
                        )}
                        {tokenError ? (
                          <p className="win-pill-danger px-2.5 py-1.5 text-xs font-bold">
                            {tokenError}
                          </p>
                        ) : null}
                      </div>
                    ) : (
                      <p className="border-l-4 border-primary bg-[var(--win-face-alt)] px-3 py-2 text-xs text-foreground">
                        Sign in to unlock a live auto-updating calendar subscription link. You can
                        still download your .ics snapshot above right now.
                      </p>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="win-panel p-4 space-y-3">
                    <div>
                      <h3 className="text-xs font-black uppercase tracking-wider text-foreground">
                        Upload .ics File
                      </h3>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Import an .ics export from Quercus, Canvas, Brightspace, or any calendar
                        app.
                      </p>
                    </div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".ics,text/calendar"
                      onChange={handleFileChange}
                      aria-label="Upload ICS calendar file"
                      className="win-input w-full text-xs file:mr-3 file:border-0 file:bg-[var(--win-face-alt)] file:px-2.5 file:py-1 file:text-xs file:font-bold"
                    />
                  </div>

                  <div className="win-panel p-4 space-y-3">
                    <div>
                      <h3 className="text-xs font-black uppercase tracking-wider text-foreground">
                        Fetch from LMS Calendar URL
                      </h3>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Paste an HTTPS or webcal:// feed link from Canvas, Quercus, or
                        Brightspace.
                      </p>
                    </div>

                    {isAccount ? (
                      <form onSubmit={handleFetchUrl} className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={remoteUrl}
                          onChange={(e) => setRemoteUrl(e.target.value)}
                          placeholder="webcal://... or https://.../calendar.ics"
                          aria-label="LMS calendar URL"
                          className="win-input min-w-[14rem] flex-1 font-mono text-xs"
                        />
                        <button
                          type="submit"
                          disabled={fetchingUrl || !remoteUrl.trim()}
                          className="win-btn win-btn-primary text-xs"
                        >
                          {fetchingUrl ? "Loading..." : "Fetch feed"}
                        </button>
                      </form>
                    ) : (
                      <p className="border-l-4 border-primary bg-[var(--win-face-alt)] px-3 py-2 text-xs text-foreground">
                        Sign in to fetch remote LMS calendar URLs directly. Guests can upload a
                        downloaded .ics file above.
                      </p>
                    )}
                  </div>

                  {importError ? (
                    <p className="win-pill-danger px-3 py-2 text-xs font-bold">{importError}</p>
                  ) : null}
                  {importSuccess ? (
                    <p className="win-pill-success px-3 py-2 text-xs font-bold">{importSuccess}</p>
                  ) : null}

                  {rows.length > 0 ? (
                    <div className="win-panel p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs font-black uppercase tracking-wider text-foreground">
                          Preview ({rows.length} events)
                        </h3>
                        <button
                          type="button"
                          onClick={handleImportSelected}
                          disabled={selectedCount === 0}
                          className="win-btn win-btn-primary text-xs"
                        >
                          Import selected ({selectedCount})
                        </button>
                      </div>

                      <div className="win-well max-h-72 overflow-y-auto divide-y divide-[var(--win-shadow)]">
                        {rows.map((row, idx) => (
                          <div
                            key={`${row.event.uid}-${idx}`}
                            className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs"
                          >
                            <input
                              type="checkbox"
                              checked={row.selected}
                              onChange={(e) => updateRow(idx, { selected: e.target.checked })}
                              aria-label={`Select ${row.event.summary}`}
                              className="win-checkbox shrink-0"
                            />
                            <div className="min-w-[10rem] flex-1">
                              <p className="truncate font-bold text-foreground">
                                {row.event.summary}
                              </p>
                              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                                <span>{row.event.dueDate}</span>
                                {row.event.alreadyExists ? (
                                  <span className="border border-[var(--win-dark)] bg-muted px-1 py-0.5 text-[10px] font-black uppercase text-foreground">
                                    Already exists
                                  </span>
                                ) : null}
                              </div>
                            </div>
                            <select
                              value={row.courseId}
                              onChange={(e) => updateRow(idx, { courseId: e.target.value })}
                              aria-label={`Course for ${row.event.summary}`}
                              className="win-input py-1 text-xs font-bold"
                            >
                              <option value="">General</option>
                              {activeCourses.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.code || c.title}
                                </option>
                              ))}
                            </select>
                            <select
                              value={row.courseId ? row.target : "task"}
                              disabled={!row.courseId}
                              onChange={(e) =>
                                updateRow(idx, { target: e.target.value as ImportTarget })
                              }
                              aria-label={`Import target for ${row.event.summary}`}
                              className="win-input py-1 text-xs font-bold"
                            >
                              <option value="task">Task</option>
                              <option value="grade_item">Grade item</option>
                            </select>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
