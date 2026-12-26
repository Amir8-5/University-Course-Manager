"use client";

import { useCallback, useState } from "react";
import { fetchWithCompression } from "@/lib/http";
import type { SyllabusParseResponse } from "@/lib/syllabus-api";
import { toCourseImport, type CourseImport } from "./to-course";

export type SyllabusParseInput =
  | {
      kind: "file";
      file: File;
      pdfMode?: "crop" | "select";
      maxPages?: number;
      selectedPages?: number[];
    }
  | {
      kind: "text";
      text: string;
    };

export function useSyllabusParse() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parse = useCallback(
    async (
      input: SyllabusParseInput,
    ): Promise<{ preview: CourseImport; truncated: boolean } | null> => {
      setError(null);
      setLoading(true);
      try {
        const form = new FormData();
        if (input.kind === "file") {
          let fileToUpload = input.file;
          if (input.file.name.toLowerCase().endsWith(".pdf")) {
            try {
              const { PDFDocument } = await import("pdf-lib");
              const arrayBuffer = await input.file.arrayBuffer();
              const pdfDoc = await PDFDocument.load(arrayBuffer);
              const pageCount = pdfDoc.getPageCount();
              const pdfMode = input.pdfMode ?? "crop";
              const maxPages = input.maxPages ?? 10;
              const selectedPages = input.selectedPages ?? [];

              let pagesToCopy: number[] = [];
              if (pdfMode === "crop") {
                if (pageCount > maxPages) {
                  pagesToCopy = Array.from({ length: maxPages }, (_, i) => i);
                }
              } else if (pdfMode === "select") {
                if (selectedPages.length === 0) {
                  setError("Please select at least one page.");
                  return null;
                }
                if (selectedPages.length > pageCount) {
                  setError("Invalid page selection.");
                  return null;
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
                fileToUpload = new File([pdfBlob], input.file.name, { type: "application/pdf" });
              }
            } catch (e) {
              console.error("Failed to process PDF locally. Falling back to original file.", e);
            }
          }
          form.append("file", fileToUpload);
        } else {
          const trimmed = input.text.trim();
          if (!trimmed) {
            setError("Paste syllabus text.");
            return null;
          }
          form.append("text", trimmed);
        }

        const headers: Record<string, string> = {};
        const token = typeof window !== "undefined" ? localStorage.getItem("admin-token") : null;
        if (token) headers["x-admin-token"] = token;

        const res = await fetchWithCompression("/api/syllabus/parse", {
          method: "POST",
          headers,
          body: form,
        });
        // An error from in front of the route (a proxy's 413 or a gateway timeout) isn't JSON.
        const data = (await res.json().catch(() => ({}))) as Partial<SyllabusParseResponse> & { error?: string };

        if (!res.ok) {
          setError(
            data.error ??
              (res.status === 413 ? "That file is too large to upload." : "Couldn't read the syllabus. Try again."),
          );
          return null;
        }
        if (!data.extraction) {
          setError("Unexpected response.");
          return null;
        }
        return { preview: toCourseImport(data.extraction), truncated: data.truncated ?? false };
      } catch (e) {
        setError(e instanceof Error ? e.message : "Network error.");
        return null;
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  return { parse, loading, error, setError };
}
