import { DEFAULT_UNIVERSITY_ID, type UniversityId, universityCodePattern } from "../universities";
import { normalizeCode } from "./code";

export type DetectedCourse = {
  code: string | null;
  title: string | null;
};

const MAX_TITLE_LENGTH = 80;
const MAX_DETECT_TEXT = 3000;

const NOISE_PHRASES_RE =
  /\b(?:course\s+outline|syllabus|fall|winter|spring|summer|session|term|section|lec\s*\d+|f\d{2}|w\d{2}|s\d{2}|20\d{2})\b/gi;

function cleanTitle(raw: string): string | null {
  const cleaned = raw
    .replace(NOISE_PHRASES_RE, " ")
    .replace(/^[\s\-–—:|/•,._]+/, "")
    .replace(/[\s\-–—:|/•,._]+$/, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  if (cleaned.length < 3) return null;
  return cleaned.slice(0, MAX_TITLE_LENGTH);
}

/**
 * Extract the most likely course code and title from plain text (syllabus header or file name).
 * Pure function: runs locally with zero network/API cost.
 */
export function detectFromText(text: string, universityId: UniversityId = DEFAULT_UNIVERSITY_ID): DetectedCourse {
  const slice = text.slice(0, MAX_DETECT_TEXT);
  if (!slice.trim()) return { code: null, title: null };

  const pattern = universityCodePattern(universityId);
  const counts = new Map<string, { count: number; firstIndex: number }>();

  let match: RegExpExecArray | null;
  while ((match = pattern.exec(slice)) !== null) {
    const normalized = normalizeCode(match[0]);
    if (normalized.length < 4) continue;
    const existing = counts.get(normalized);
    if (existing) {
      existing.count += 1;
    } else {
      counts.set(normalized, { count: 1, firstIndex: match.index });
    }
  }

  if (counts.size === 0) return { code: null, title: null };

  let bestCode = "";
  let bestCount = -1;
  let bestIndex = Infinity;
  for (const [code, info] of counts.entries()) {
    if (info.count > bestCount || (info.count === bestCount && info.firstIndex < bestIndex)) {
      bestCode = code;
      bestCount = info.count;
      bestIndex = info.firstIndex;
    }
  }

  // Extract title from the rest of the line containing the winning code's first occurrence.
  const lineStart = slice.lastIndexOf("\n", bestIndex);
  const lineEnd = slice.indexOf("\n", bestIndex);
  const line = slice.slice(lineStart === -1 ? 0 : lineStart + 1, lineEnd === -1 ? slice.length : lineEnd);

  const linePattern = universityCodePattern(universityId);
  const withoutCode = line.replace(linePattern, " ");
  const title = cleanTitle(withoutCode);

  return { code: bestCode, title };
}

/**
 * Detect course code and title from a syllabus file name (e.g. `CSC384H1_Syllabus_F26.pdf`).
 */
export function detectFromFileName(
  fileName: string,
  universityId: UniversityId = DEFAULT_UNIVERSITY_ID,
): DetectedCourse {
  const withoutExt = fileName.replace(/\.[^.]+$/, "");
  const spaced = withoutExt.replace(/[_-]+/g, " ");
  return detectFromText(spaced, universityId);
}

/**
 * Read the first 2 pages of a PDF in the browser via pdf.js (shipped with `react-pdf`).
 * Returns empty string if reading fails or runs outside the browser.
 */
async function readPdfFirstPagesText(file: File): Promise<string> {
  if (typeof window === "undefined") return "";
  try {
    const { pdfjs } = await import("react-pdf");
    const data = new Uint8Array(await file.arrayBuffer());
    const doc = await pdfjs.getDocument({ data }).promise;
    const pageCount = Math.min(doc.numPages, 2);
    const parts: string[] = [];
    for (let i = 1; i <= pageCount; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const lines: string[] = [];
      let currentLine = "";
      for (const item of content.items) {
        if ("str" in item) {
          currentLine += item.str;
          if ("hasEOL" in item && item.hasEOL) {
            lines.push(currentLine);
            currentLine = "";
          } else {
            currentLine += " ";
          }
        }
      }
      if (currentLine) lines.push(currentLine);
      parts.push(lines.join("\n"));
    }
    await doc.destroy();
    return parts.join("\n").slice(0, MAX_DETECT_TEXT);
  } catch {
    return "";
  }
}

/**
 * Detect course code and title from a syllabus File in the browser.
 * - PDFs: reads the first 2 pages via pdf.js, falling back to the file name.
 * - Word / PowerPoint / images: file name only (reading contents requires paid LlamaParse).
 */
export async function detectFromSyllabusFile(
  file: File,
  universityId: UniversityId = DEFAULT_UNIVERSITY_ID,
): Promise<DetectedCourse> {
  const fromName = detectFromFileName(file.name, universityId);
  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  if (!isPdf) return fromName;

  const text = await readPdfFirstPagesText(file);
  if (!text) return fromName;
  const fromText = detectFromText(text, universityId);
  return {
    code: fromText.code ?? fromName.code,
    title: fromText.title ?? fromName.title,
  };
}
