"use client";

import { useCallback, useState } from "react";
import type { SyllabusParseItem } from "@/lib/syllabus-api";
import type { GradeItemKind } from "@/lib/types";
import { useCoursesStore } from "@/lib/store";
import { fetchWithCompression } from "@/lib/http";
import { FileUp, Lock, Sparkles } from "lucide-react";
import dynamic from "next/dynamic";
import { WinCloseButton, useEscapeKey } from "./WinChrome";
import { WinNumberInput } from "./WinNumberInput";

const PdfPageSelector = dynamic(() => import("./PdfPageSelector").then((m) => m.PdfPageSelector), { ssr: false });

type Props = {
  courseId: string;
  existingItemCount: number;
};

const KIND_LABEL: Record<GradeItemKind, string> = {
  assignment: "Assignment",
  test: "Test",
  other: "Other",
};

export function SyllabusImportDialog({ courseId, existingItemCount }: Props) {
  const importGradeItems = useCoursesStore((s) => s.importGradeItems);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"file" | "text">("text");
  const [pastedText, setPastedText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<SyllabusParseItem[] | null>(null);
  const [warnings, setWarnings] = useState<string[] | undefined>(undefined);
  const [mode, setMode] = useState<"append" | "replace">("append");
  const [maxPages, setMaxPages] = useState<number>(10);
  const [pdfMode, setPdfMode] = useState<"crop" | "select">("crop");
  const [selectedPages, setSelectedPages] = useState<number[]>([]);

  const reset = useCallback(() => {
    setPastedText("");
    setFile(null);
    setError(null);
    setPreview(null);
    setWarnings(undefined);
    setMode("append");
    setTab("text");
    setPdfMode("crop");
    setSelectedPages([]);
  }, []);

  const close = useCallback(() => {
    reset();
    setOpen(false);
  }, [reset]);

  useEscapeKey(open, close);

  const parseSyllabus = async () => {
    const adminToken = localStorage.getItem("admin-token");
    const ONE_DAY_MS = 24 * 60 * 60 * 1000;

    // We store an array of timestamps in localStorage loosely matching the server logic for better UX
    let parseHistory: number[] = [];
    try {
      parseHistory = JSON.parse(localStorage.getItem("parse-history") || "[]");
    } catch { parseHistory = []; }

    const now = Date.now();
    const recentParses = parseHistory.filter(t => now - t < ONE_DAY_MS);

    if (!adminToken && recentParses.length >= 2) {
      setError("Daily limit reached. You can only perform two syllabus parses per day.");
      return;
    }

    setError(null);
    setPreview(null);
    setWarnings(undefined);
    setLoading(true);
    try {
      const form = new FormData();
      if (tab === "file" && file) {
        let fileToUpload = file;
        if (file.name.toLowerCase().endsWith(".pdf")) {
          try {
            const { PDFDocument } = await import("pdf-lib");
            const arrayBuffer = await file.arrayBuffer();
            const pdfDoc = await PDFDocument.load(arrayBuffer);
            const pageCount = pdfDoc.getPageCount();

            let pagesToCopy: number[] = [];

            if (pdfMode === "crop") {
              // Shorter PDFs are uploaded whole; only longer ones get cropped.
              if (pageCount > maxPages) {
                pagesToCopy = Array.from({ length: maxPages }, (_, i) => i);
              }
            } else if (pdfMode === "select") {
              if (selectedPages.length === 0) {
                setLoading(false);
                setError("Please select at least one page.");
                return;
              }
              if (selectedPages.length > pageCount) {
                setLoading(false);
                setError("Invalid page selection.");
                return;
              }
              if (selectedPages.length < pageCount) {
                pagesToCopy = selectedPages;
              }
            }

            if (pagesToCopy.length > 0) {
              const newPdf = await PDFDocument.create();
              const copiedPages = await newPdf.copyPages(pdfDoc, pagesToCopy);
              copiedPages.forEach((page) => newPdf.addPage(page));

              const pdfBytes = await newPdf.save();
              const pdfBlob = new Blob([pdfBytes.buffer as ArrayBuffer], { type: "application/pdf" });
              fileToUpload = new File([pdfBlob], file.name, { type: "application/pdf" });
            }
          } catch (e) {
            console.error("Failed to process PDF locally. Falling back to original file.", e);
          }
        }
        form.append("file", fileToUpload);
      } else if (tab === "text" && pastedText.trim()) {
        form.append("text", pastedText.trim());
      } else {
        setError(tab === "file" ? "Choose a file." : "Paste syllabus text.");
        setLoading(false);
        return;
      }

      const headers: Record<string, string> = {};
      const token = localStorage.getItem("admin-token");
      if (token) {
        headers["x-admin-token"] = token;
      }

      const res = await fetchWithCompression("/api/syllabus/parse", {
        method: "POST",
        headers,
        body: form,
      });
      const data = (await res.json()) as {
        items?: SyllabusParseItem[];
        warnings?: string[];
        error?: string;
      };

      if (!res.ok) {
        setError(data.error ?? "Request failed.");
        setLoading(false);
        return;
      }

      if (!data.items) {
        setError("Unexpected response.");
        setLoading(false);
        return;
      }

      setPreview(data.items);
      setWarnings(data.warnings);

      // Update local history for UX
      const currentHistory = JSON.parse(localStorage.getItem("parse-history") || "[]");
      currentHistory.push(Date.now());
      localStorage.setItem("parse-history", JSON.stringify(currentHistory));
    } catch (e) {
      if (e instanceof Error) {
        setError(e.message);
      } else {
        setError("Network error.");
      }
    } finally {
      setLoading(false);
    }
  };

  const apply = () => {
    if (!preview?.length) return;
    if (
      mode === "replace" &&
      existingItemCount > 0 &&
      !window.confirm(
        `Replace all ${existingItemCount} existing row(s) with ${preview.length} imported row(s)?`,
      )
    ) {
      return;
    }
    importGradeItems(
      courseId,
      preview.map((i) => ({
        name: i.name,
        kind: i.kind,
        weight: i.weightPercent,
      })),
      mode,
    );
    close();
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="win-btn win-btn-accent"
      >
        <FileUp className="h-4 w-4" aria-hidden="true" />
        Import from syllabus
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
            aria-labelledby="syllabus-import-title"
            className="win-window flex max-h-[90vh] w-full max-w-2xl flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="win-titlebar shrink-0">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                <h2 id="syllabus-import-title" className="font-mono text-xs sm:text-sm">
                  SYLLABUS_PARSER.EXE — IMPORT FROM SYLLABUS
                </h2>
              </div>
              <div className="flex items-center gap-1.5">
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
                <WinCloseButton onClick={close} label="Close syllabus import dialog" />
              </div>
            </div>

            <div className="overflow-y-auto p-5 space-y-4">
              <p className="text-xs font-mono uppercase text-muted-foreground">
                Max two syllabus parses per day.
              </p>

              {/* Accessible Tabs */}
              <div className="inline-flex gap-1 border-b-2 border-[var(--win-dark)] w-full pb-2" role="tablist" aria-label="Import source">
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

              {error ? (
                <p className="win-pill-danger px-3 py-2 text-sm font-bold" role="alert">
                  {error}
                </p>
              ) : null}

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void parseSyllabus()}
                  className="win-btn win-btn-primary"
                >
                  {loading ? "Parsing…" : "Parse syllabus"}
                </button>
                <button type="button" onClick={close} className="win-btn">
                  Cancel
                </button>
              </div>

              {preview !== null && preview.length === 0 ? (
                <p className="win-well p-4 text-sm text-muted-foreground">
                  No graded items were extracted. Try a clearer grading section, another format, or
                  paste more text.
                </p>
              ) : null}

              {preview && preview.length > 0 ? (
                <div className="border-t-2 border-[var(--win-dark)] pt-4 space-y-4">
                  <h3 className="text-xs font-black uppercase tracking-wider text-foreground">
                    Preview ({preview.length} items)
                  </h3>
                  {warnings?.length ? (
                    <ul className="win-pill-warn list-inside list-disc p-3 text-sm font-semibold">
                      {warnings.map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                    </ul>
                  ) : null}
                  <div className="win-well overflow-x-auto">
                    <table className="win-table w-full border-collapse text-sm">
                      <thead>
                        <tr className="border-b-2 border-[var(--win-dark)] bg-[var(--win-face-alt)] text-left text-xs font-black uppercase text-foreground">
                          <th className="px-3 py-2">Name</th>
                          <th className="px-3 py-2">Type</th>
                          <th className="px-3 py-2">Weight (%)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {preview.map((row, idx) => (
                          <tr key={`${row.name}-${idx}`} className="border-b border-[var(--win-shadow)] last:border-0">
                            <td className="px-3 py-2 font-bold text-foreground">{row.name}</td>
                            <td className="px-3 py-2 font-mono text-xs uppercase text-foreground">{KIND_LABEL[row.kind]}</td>
                            <td className="px-3 py-2 font-mono font-bold tabular-nums text-foreground">
                              {row.weightPercent.toFixed(2)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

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
                      <span>Append to existing rows</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
                      <input
                        type="radio"
                        name="import-mode"
                        checked={mode === "replace"}
                        onChange={() => setMode("replace")}
                        className="win-radio"
                      />
                      <span>Replace all existing rows</span>
                    </label>
                  </fieldset>

                  <button
                    type="button"
                    onClick={apply}
                    className="win-btn win-btn-primary"
                  >
                    Apply to course
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
