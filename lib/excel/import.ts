import type { CellValue, Worksheet } from "exceljs";
import type { Course, GradeItem } from "../types";
import type { Category, GradingScheme } from "../grading/types";
import { normalizeCode } from "../library/code";
import { IdSchema } from "../validation";

export type ParsedExcelCourse = {
  /** Exact course ID from `_cm` if present, else null. */
  metaCourseId: string | null;
  code: string;
  title: string;
  creditHours: number;
  passFail: boolean;
  grading: Course["grading"];
  items: GradeItem[];
};

export type ExcelImportResult = {
  courses: ParsedExcelCourse[];
  hasMeta: boolean;
  error: string | null;
};

function cellText(val: CellValue): string {
  if (val === null || val === undefined) return "";
  if (typeof val === "object") {
    if ("result" in val && val.result !== undefined && val.result !== null) return String(val.result).trim();
    if ("richText" in val && Array.isArray(val.richText)) return val.richText.map((r) => r.text).join("").trim();
    if (val instanceof Date) return val.toISOString().slice(0, 10);
    return "";
  }
  return String(val).trim();
}

function cellNumber(val: CellValue): number | null {
  if (val === null || val === undefined || val === "") return null;
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  if (typeof val === "object" && "result" in val && typeof val.result === "number") {
    return Number.isFinite(val.result) ? val.result : null;
  }
  const n = Number(String(val).replace(/%$/, "").trim());
  return Number.isFinite(n) ? n : null;
}

function cellDateIso(val: CellValue): string | null {
  if (val === null || val === undefined || val === "") return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === "number" && val > 20000 && val < 80000) {
    // Excel serial date (1900 epoch)
    const utcMs = Date.UTC(1899, 11, 30) + Math.round(val) * 86_400_000;
    return new Date(utcMs).toISOString().slice(0, 10);
  }
  const s = cellText(val);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  return null;
}

function findHeaderRow(ws: Worksheet, expectedCols: string[]): number | null {
  const maxScan = Math.min(ws.rowCount, 120);
  for (let r = 1; r <= maxScan; r++) {
    const matches = expectedCols.every((expected, idx) =>
      cellText(ws.getCell(r, idx + 1).value).toLowerCase().includes(expected.toLowerCase()),
    );
    if (matches) return r;
  }
  return null;
}

function parseTitleCell(raw: string, sheetName: string): { code: string; title: string } {
  const split = raw.split(/\s*[—–\-:]\s*/);
  if (split.length >= 2 && split[0].trim().length > 0) {
    return {
      code: split[0].trim().slice(0, 50),
      title: split.slice(1).join(" - ").trim().slice(0, 255) || sheetName,
    };
  }
  return {
    code: sheetName.slice(0, 50),
    title: raw.slice(0, 255) || sheetName,
  };
}

function toPercent(raw: number | null): number {
  if (raw === null) return 0;
  // Workbook stores percentages as 0–1 fractions; guard against whole numbers > 1.
  const pct = raw <= 1.0001 && raw >= 0 ? raw * 100 : raw;
  return Math.round(Math.min(100, Math.max(0, pct)) * 100) / 100;
}

/**
 * Parse a Grade_Tracker-layout Excel workbook (ArrayBuffer or Buffer) into courses.
 * Rejects files that don't contain valid Course Manager category & grade headers.
 */
export async function parseGradeTrackerWorkbook(
  buffer: ArrayBuffer | Uint8Array,
): Promise<ExcelImportResult> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as ArrayBuffer);

  // Read optional hidden `_cm` sheet for exact IDs
  const metaSheet = wb.getWorksheet("_cm");
  const hasMeta = Boolean(metaSheet);
  const courseIdBySheet = new Map<string, string>();
  const catIdBySheetRow = new Map<string, string>();
  const itemIdBySheetRow = new Map<string, string>();

  if (metaSheet) {
    metaSheet.eachRow((row, rowNumber) => {
      if (rowNumber <= 2) return;
      const kind = cellText(row.getCell(1).value);
      const sheetName = cellText(row.getCell(2).value);
      const ref = cellText(row.getCell(3).value);
      const id = cellText(row.getCell(4).value);
      if (!IdSchema.safeParse(id).success) return;
      if (kind === "course") courseIdBySheet.set(sheetName, id);
      else if (kind === "category") catIdBySheetRow.set(`${sheetName}:${ref}`, id);
      else if (kind === "item") itemIdBySheetRow.set(`${sheetName}:${ref}`, id);
    });
  }

  // Read credits & pass/fail from Overall sheet when present
  const overallInfo = new Map<string, { credits: number; passFail: boolean }>();
  const overall = wb.getWorksheet("Overall");
  if (overall) {
    const headerRow = findHeaderRow(overall, ["Course", "Title", "Credits"]);
    if (headerRow) {
      for (let r = headerRow + 1; r <= overall.rowCount; r++) {
        const label = cellText(overall.getCell(r, 1).value);
        if (!label || label.toLowerCase() === "overall") break;
        const credits = cellNumber(overall.getCell(r, 3).value) ?? 0.5;
        const pf = cellText(overall.getCell(r, 12).value).toLowerCase() === "yes";
        overallInfo.set(normalizeCode(label), { credits, passFail: pf });
      }
    }
  }

  const courses: ParsedExcelCourse[] = [];

  for (const ws of wb.worksheets) {
    const lower = ws.name.toLowerCase();
    if (lower === "overall" || lower === "what i need" || lower === "_cm") continue;

    const catHeaderRow = findHeaderRow(ws, ["Category", "Items", "Drop lowest"]);
    const gradesHeaderRow = findHeaderRow(ws, ["Category", "Item", "Due date", "Points earned", "Points possible"]);
    if (!catHeaderRow || !gradesHeaderRow) continue;

    const { code, title } = parseTitleCell(cellText(ws.getCell("A1").value), ws.name);
    const meta = overallInfo.get(normalizeCode(code)) ?? overallInfo.get(normalizeCode(ws.name));

    // Read rules from E5:E8
    const minPctRaw = cellNumber(ws.getCell("E5").value);
    const capPctRaw = cellNumber(ws.getCell("E6").value);
    const bonusRaw = cellNumber(ws.getCell("E7").value);
    const finalCatName = cellText(ws.getCell("E8").value).toLowerCase();

    // Detect extra scheme columns after column 10 ("Points earned")
    const schemeCols: Array<{ col: number; name: string }> = [];
    for (let c = 11; c <= 20; c++) {
      const h = cellText(ws.getCell(catHeaderRow, c).value);
      if (!h) break;
      schemeCols.push({ col: c, name: h });
    }

    const categories: Category[] = [];
    const catIdByName = new Map<string, string>();
    const schemeWeights: Map<string, number>[] = schemeCols.map(() => new Map());

    for (let r = catHeaderRow + 1; r < gradesHeaderRow; r++) {
      const name = cellText(ws.getCell(r, 1).value);
      if (!name || name.toLowerCase() === "total") break;
      const expectedCount = cellNumber(ws.getCell(r, 2).value);
      const dropLowest = cellNumber(ws.getCell(r, 3).value) ?? 0;
      const weight = toPercent(cellNumber(ws.getCell(r, 8).value));

      const catId = catIdBySheetRow.get(`${ws.name}:${r}`) ?? crypto.randomUUID();
      catIdByName.set(name.toLowerCase(), catId);

      const category: Category = { id: catId, name, weight };
      if (dropLowest > 0) category.dropLowest = Math.round(dropLowest);
      if (expectedCount !== null && expectedCount > 0) category.expectedCount = Math.round(expectedCount);
      categories.push(category);

      schemeCols.forEach((sc, si) => {
        const w = cellNumber(ws.getCell(r, sc.col).value);
        if (w !== null) schemeWeights[si].set(catId, toPercent(w));
      });
    }

    const items: GradeItem[] = [];
    for (let r = gradesHeaderRow + 1; r <= ws.rowCount; r++) {
      const catName = cellText(ws.getCell(r, 1).value);
      const itemName = cellText(ws.getCell(r, 2).value);
      if (!catName && !itemName) break;

      const dueDate = cellDateIso(ws.getCell(r, 3).value);
      const score = cellNumber(ws.getCell(r, 4).value);
      const possible = cellNumber(ws.getCell(r, 5).value);
      const categoryId = catIdByName.get(catName.toLowerCase()) ?? null;
      const id = itemIdBySheetRow.get(`${ws.name}:${r}`) ?? crypto.randomUUID();

      items.push({
        id,
        kind: /midterm|exam|final|test|quiz/i.test(`${catName} ${itemName}`) ? "test" : "assignment",
        name: itemName || catName || "Item",
        score: score !== null && score >= 0 ? Math.min(1000, score) : null,
        weight: 0,
        categoryId,
        possible: possible !== null && possible > 0 ? Math.min(1000, possible) : null,
        dueDate,
        workStatus: score !== null ? "graded" : "todo",
      });
    }

    // Build alternative schemes (skip Scheme 1 which duplicates the base weights column)
    const schemes: GradingScheme[] = [];
    if (schemeCols.length > 1) {
      for (let si = 1; si < schemeCols.length; si++) {
        const weightsObj: Record<string, number> = {};
        for (const [cid, w] of schemeWeights[si].entries()) weightsObj[cid] = w;
        schemes.push({ id: crypto.randomUUID(), name: schemeCols[si].name, weights: weightsObj });
      }
    }

    const finalCategoryId = finalCatName ? (catIdByName.get(finalCatName) ?? null) : null;
    const finalExamRule =
      minPctRaw !== null && minPctRaw > 0
        ? {
            minPercent: toPercent(minPctRaw),
            capPercent: capPctRaw !== null && capPctRaw > 0 ? toPercent(capPctRaw) : null,
          }
        : null;

    courses.push({
      metaCourseId: courseIdBySheet.get(ws.name) ?? null,
      code,
      title,
      creditHours: meta?.credits ?? 0.5,
      passFail: meta?.passFail ?? false,
      grading: {
        categories,
        schemes,
        finalCategoryId,
        finalExamRule,
        bonusPoints: toPercent(bonusRaw),
      },
      items,
    });
  }

  if (courses.length === 0) {
    return { courses: [], hasMeta, error: "Not in the Course Manager layout" };
  }

  return { courses, hasMeta, error: null };
}
