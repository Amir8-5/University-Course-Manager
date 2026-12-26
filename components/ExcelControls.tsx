"use client";

import { useRef, useState } from "react";
import { Download, Upload, FileSpreadsheet } from "lucide-react";
import type { ParsedExcelCourse } from "@/lib/excel/import";
import { emptyGrading } from "@/lib/grading/course";
import { normalizeCode } from "@/lib/library/code";
import { useCoursesStore } from "@/lib/store";
import { useGpaScaleStore } from "@/lib/gpa-store";
import { importProblem } from "@/lib/syllabus/apply";
import { withFreshIds } from "@/lib/syllabus/fresh-ids";
import type { CourseImport } from "@/lib/syllabus/to-course";
import { WinCloseButton, useEscapeKey } from "./WinChrome";

export function ExcelControls() {
  const courses = useCoursesStore((s) => s.courses);
  const addCourseFromImport = useCoursesStore((s) => s.addCourseFromImport);
  const importSyllabus = useCoursesStore((s) => s.importSyllabus);
  const updateCourseMeta = useCoursesStore((s) => s.updateCourseMeta);
  const updateGrading = useCoursesStore((s) => s.updateGrading);
  const grades = useGpaScaleStore((s) => s.grades);
  const priorRecord = useGpaScaleStore((s) => s.priorRecord);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ParsedExcelCourse[] | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());

  useEscapeKey(preview !== null, () => setPreview(null));

  const findMatch = (pc: ParsedExcelCourse) => {
    if (pc.metaCourseId) {
      const byId = courses.find((c) => c.id === pc.metaCourseId);
      if (byId) return byId;
    }
    const norm = normalizeCode(pc.code);
    if (!norm) return undefined;
    return courses.find((c) => normalizeCode(c.code) === norm);
  };

  const handleExport = async () => {
    setError(null);
    setExporting(true);
    try {
      const { downloadGradeTrackerExcel } = await import("@/lib/excel/export");
      await downloadGradeTrackerExcel({ courses, grades, priorRecord });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not export Excel file.");
    } finally {
      setExporting(false);
    }
  };

  const handleFileChange = async (file: File | null) => {
    if (!file) return;
    setError(null);
    try {
      const { parseGradeTrackerWorkbook } = await import("@/lib/excel/import");
      const buf = await file.arrayBuffer();
      const result = await parseGradeTrackerWorkbook(buf);
      if (result.error) {
        setError(result.error);
        return;
      }
      setPreview(result.courses);
      const initial = new Set<number>();
      result.courses.forEach((pc, idx) => {
        const match = findMatch(pc);
        if (!match || match.status !== "completed") initial.add(idx);
      });
      setSelected(initial);
    } catch {
      setError("Not in the Course Manager layout");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const applyImport = () => {
    if (!preview) return;
    setError(null);
    const problems: string[] = [];
    preview.forEach((pc, idx) => {
      if (!selected.has(idx)) return;
      const match = findMatch(pc);
      if (match && match.status === "completed") return; // Never overwrite completed courses

      const imp: CourseImport = {
        categories: pc.grading.categories,
        items: pc.items,
        schemes: pc.grading.schemes,
        finalCategoryId: pc.grading.finalCategoryId,
        finalExamRule: pc.grading.finalExamRule,
        warnings: [],
        notes: [],
      };

      const problem = importProblem({ items: [], grading: emptyGrading() }, imp, "replace");
      if (problem) {
        problems.push(`${pc.code || pc.title}: ${problem}`);
        return;
      }
      if (match) {
        // The file's own IDs only belong to the course it was exported from. Item IDs are unique
        // across all courses, so putting them in a different one would make its saves fail.
        importSyllabus(match.id, pc.metaCourseId === match.id ? imp : withFreshIds(imp), "replace");
        updateGrading(match.id, { bonusPoints: pc.grading.bonusPoints });
        updateCourseMeta(match.id, {
          title: pc.title,
          code: pc.code,
          creditHours: pc.creditHours,
          passFail: pc.passFail,
        });
      } else {
        const id = addCourseFromImport(
          { title: pc.title, code: pc.code, creditHours: pc.creditHours },
          imp,
        );
        updateCourseMeta(id, { passFail: pc.passFail });
        updateGrading(id, { bonusPoints: pc.grading.bonusPoints });
      }
    });
    setPreview(null);
    if (problems.length > 0) setError(problems.join(" "));
  };

  return (
    <>
      <button type="button" onClick={handleExport} disabled={exporting} className="win-btn">
        <Download className="h-4 w-4" aria-hidden="true" />
        {exporting ? "Exporting…" : "Download Excel"}
      </button>

      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx"
        className="sr-only"
        onChange={(e) => void handleFileChange(e.target.files?.[0] ?? null)}
      />
      <button type="button" onClick={() => fileInputRef.current?.click()} className="win-btn">
        <Upload className="h-4 w-4" aria-hidden="true" />
        Import Excel
      </button>

      {error ? (
        <span className="win-pill-danger px-2.5 py-1 text-xs font-bold" role="alert">
          {error}
        </span>
      ) : null}

      {preview ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          role="presentation"
          onClick={() => setPreview(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="excel-import-title"
            className="win-window w-full max-w-lg max-h-[85vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="win-titlebar shrink-0">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                <h2 id="excel-import-title" className="font-mono text-xs sm:text-sm">
                  EXCEL_IMPORT.EXE — PREVIEW
                </h2>
              </div>
              <WinCloseButton onClick={() => setPreview(null)} label="Close Excel import dialog" />
            </div>

            <div className="overflow-y-auto p-5 space-y-4">
              <p className="text-xs text-muted-foreground">
                Select which courses to import. Completed courses are never overwritten.
              </p>

              <ul className="space-y-2">
                {preview.map((pc, idx) => {
                  const match = findMatch(pc);
                  const blocked = match?.status === "completed";
                  const label = blocked
                    ? `Skipped (${match.code || match.title} is completed)`
                    : match
                      ? `Replaces ${match.code || match.title} (in progress)`
                      : "New course";

                  return (
                    <li key={`${pc.code}-${idx}`} className="win-panel p-3 flex items-start gap-2.5 text-xs">
                      <input
                        type="checkbox"
                        disabled={blocked}
                        checked={selected.has(idx)}
                        onChange={() => {
                          setSelected((prev) => {
                            const next = new Set(prev);
                            if (next.has(idx)) next.delete(idx);
                            else next.add(idx);
                            return next;
                          });
                        }}
                        className="mt-0.5"
                      />
                      <div className="min-w-0">
                        <p className="font-bold text-foreground">
                          <span className="font-mono">{pc.code}</span> — {pc.title}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {label} · {pc.grading.categories.length} categories · {pc.items.length} items
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>

              <div className="flex justify-end gap-2 pt-2 border-t border-[var(--win-shadow)]">
                <button type="button" onClick={() => setPreview(null)} className="win-btn">
                  Cancel
                </button>
                <button type="button" onClick={applyImport} className="win-btn win-btn-primary">
                  Import selected ({selected.size})
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
