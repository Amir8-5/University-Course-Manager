"use client";

import { useCallback, useState, useRef, useEffect } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import { Check, Maximize2 } from "lucide-react";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";
import { WinCloseButton, useEscapeKey } from "./WinChrome";

// Configure PDF worker
// Served from this app, not a CDN, so no third party's code runs on the user's file.
pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();

interface Props {
  file: File;
  selectedPages: number[];
  onChange: (pages: number[]) => void;
  maxSelectablePages?: number;
}

export function PdfPageSelector({ file, selectedPages, onChange, maxSelectablePages = 15 }: Props) {
  const [numPages, setNumPages] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expandedPage, setExpandedPage] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const closePreview = useCallback(() => setExpandedPage(null), []);
  useEscapeKey(expandedPage !== null, closePreview);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      if (e.deltaY !== 0 && e.deltaX === 0) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  function onDocumentLoadSuccess({ numPages }: { numPages: number }) {
    setNumPages(numPages);
    setError(null);
  }

  function onDocumentLoadError(err: Error) {
    setError("Failed to load PDF.");
    console.error(err);
  }

  const togglePage = (pageIndex: number) => {
    if (selectedPages.includes(pageIndex)) {
      onChange(selectedPages.filter((p) => p !== pageIndex));
    } else {
      if (maxSelectablePages && selectedPages.length >= maxSelectablePages) {
        alert(`You can only select up to ${maxSelectablePages} pages.`);
        return;
      }
      const newSelection = [...selectedPages, pageIndex].sort((a, b) => a - b);
      onChange(newSelection);
    }
  };

  const selectAll = () => {
    if (numPages) {
      if (maxSelectablePages && numPages > maxSelectablePages) {
        alert(`Document has ${numPages} pages which exceeds the maximum allowed selection (${maxSelectablePages}). Please select pages manually.`);
        return;
      }
      const all = Array.from({ length: numPages }, (_, i) => i);
      onChange(all);
    }
  };

  return (
    <div className="win-well p-3">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-black uppercase tracking-wider text-foreground">
          Select pages
        </h3>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={selectAll}
            className="win-btn win-btn-primary py-1 px-2.5 text-xs"
            disabled={numPages === null}
          >
            Select All
          </button>
          <button
            type="button"
            onClick={() => onChange([])}
            className="win-btn py-1 px-2.5 text-xs"
            disabled={selectedPages.length === 0}
          >
            Clear
          </button>
        </div>
      </div>

      {error && (
        <p className="win-pill-danger mb-2 px-2 py-1 text-xs font-bold" role="alert">
          {error}
        </p>
      )}

      <div
        ref={scrollRef}
        className="relative overflow-x-auto whitespace-nowrap pb-3"
      >
        <Document
          file={file}
          onLoadSuccess={onDocumentLoadSuccess}
          onLoadError={onDocumentLoadError}
          className="inline-flex min-h-[155px] items-center gap-3"
          loading={
            <div className="flex animate-pulse gap-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-[140px] w-[100px] border-2 border-[var(--win-dark)] bg-muted" />
              ))}
            </div>
          }
        >
          {numPages !== null &&
            Array.from(new Array(numPages), (_, index) => {
              const pageNumber = index + 1;
              const isSelected = selectedPages.includes(index);

              return (
                <div
                  key={`page_${pageNumber}`}
                  className={`relative inline-flex shrink-0 flex-col items-center border-2 p-1.5 select-none transition-colors ${
                    isSelected
                      ? "border-primary bg-accent/40"
                      : "border-[var(--win-shadow)] bg-[var(--win-face-alt)] hover:border-[var(--win-dark)]"
                  }`}
                >
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    aria-label={`Page ${pageNumber}, ${isSelected ? "selected" : "not selected"}`}
                    onClick={() => togglePage(index)}
                    onDoubleClick={() => setExpandedPage(pageNumber)}
                    className="cursor-pointer text-left"
                  >
                    <Page
                      pageNumber={pageNumber}
                      width={100}
                      renderTextLayer={false}
                      renderAnnotationLayer={false}
                      className="border border-[var(--win-dark)] bg-white pointer-events-none"
                    />
                    <div className="mt-1.5 flex items-center justify-between gap-1 px-0.5">
                      <span className="font-mono text-xs font-bold text-foreground">
                        P.{pageNumber}
                      </span>
                      <span
                        className={`flex h-4 w-4 items-center justify-center border border-[var(--win-dark)] ${
                          isSelected
                            ? "bg-primary text-primary-foreground"
                            : "bg-[var(--win-well)] text-transparent"
                        }`}
                        aria-hidden="true"
                      >
                        <Check className="h-3 w-3 stroke-[3]" />
                      </span>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpandedPage(pageNumber)}
                    aria-label={`Preview page ${pageNumber}`}
                    title={`Preview page ${pageNumber}`}
                    className="win-ctrl-btn absolute top-2 right-2 z-10"
                  >
                    <Maximize2 className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
        </Document>
      </div>

      <p className="mt-2 font-mono text-xs text-muted-foreground">
        Selected: <span className="font-black text-foreground">{selectedPages.length}</span>{" "}
        {maxSelectablePages ? `/ ${maxSelectablePages} (Max)` : ""} pages
      </p>

      {expandedPage !== null && (
        <div
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-black/60 p-4"
          role="presentation"
          onClick={(e) => {
            e.stopPropagation();
            closePreview();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pdf-preview-title"
            className="win-window relative flex max-h-[90vh] max-w-[95vw] flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="win-titlebar shrink-0">
              <h3 id="pdf-preview-title" className="font-mono text-xs sm:text-sm">
                PDF_VIEWER.EXE — PREVIEW PAGE {expandedPage}
              </h3>
              <WinCloseButton onClick={closePreview} label="Close page preview" />
            </div>
            <div className="overflow-y-auto bg-[var(--win-well)] p-4">
              <Document file={file}>
                <Page
                  pageNumber={expandedPage}
                  width={Math.min(typeof window !== "undefined" ? window.innerWidth * 0.85 : 800, 1200)}
                  renderTextLayer={true}
                  renderAnnotationLayer={true}
                  className="mx-auto border-2 border-[var(--win-dark)] bg-white"
                />
              </Document>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
