import type { Workbook } from "exceljs";
import type { Course, GradeItem } from "../types";
import type { GradeRow, PriorRecord } from "../gpa-scales";
import { DEFAULT_4_SCALE } from "../gpa-scales";
import { gradeCourseModel, isStandalone, CATEGORY_WEIGHTS } from "../grading/course";
import { defaultCategoryWeight } from "../grading/engine";

const INVALID_SHEET_CHARS = /[:\\/?*[\]]/g;

// Classic Grade_Tracker color coding (ARGB hex)
const FILL_HEADER = "FFD9E1F2";
const FILL_INPUT_BLUE = "FFEAF1FB";
const FILL_GRADE_YELLOW = "FFFFF2CC";
const FILL_TOTAL = "FFEDEDED";
const FONT_BLUE = "FF0000FF";
const FONT_GREEN = "FF008000";
const FONT_BLACK = "FF000000";

function safeSheetName(raw: string, used: Set<string>): string {
  const base = raw.replace(INVALID_SHEET_CHARS, " ").trim().slice(0, 31) || "Course";
  let candidate = base;
  let n = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffix = ` (${n++})`;
    candidate = `${base.slice(0, 31 - suffix.length)}${suffix}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function colLetter(colIndex1: number): string {
  let n = colIndex1;
  let s = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function quoteSheet(name: string): string {
  return `'${name.replace(/'/g, "''")}'`;
}

function parseDateCell(iso: string | null): Date | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function styleHeaderCell(cell: import("exceljs").Cell) {
  cell.font = { bold: true, color: { argb: FONT_BLACK } };
  cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILL_HEADER } };
  cell.border = {
    bottom: { style: "thin", color: { argb: "FF888888" } },
  };
}

function styleBorderThin(cell: import("exceljs").Cell) {
  cell.border = {
    top: { style: "thin", color: { argb: "FFCCCCCC" } },
    left: { style: "thin", color: { argb: "FFCCCCCC" } },
    bottom: { style: "thin", color: { argb: "FFCCCCCC" } },
    right: { style: "thin", color: { argb: "FFCCCCCC" } },
  };
}

type ExportCategoryRow = {
  id: string;
  /** Unique in the sheet; `label` is the name as the user typed it. */
  name: string;
  label: string;
  weight: number;
  expectedCount: number;
  dropLowest: number;
  aggregation: "equal" | "points";
  rankWeights?: number[];
  isStandalone: boolean;
  items: GradeItem[];
};

function buildCourseCategoryRows(course: Course): ExportCategoryRow[] {
  const rows: ExportCategoryRow[] = [];
  for (const cat of course.grading.categories) {
    const items = course.items.filter((i) => i.categoryId === cat.id);
    const expectedCount = Math.max(items.length, cat.expectedCount ?? 0, 1);
    rows.push({
      id: cat.id,
      name: cat.name.trim() || "Category",
      label: cat.name,
      weight: defaultCategoryWeight(cat),
      expectedCount,
      dropLowest: cat.dropLowest ?? 0,
      aggregation: cat.aggregation ?? "equal",
      rankWeights: cat.rankWeights,
      isStandalone: false,
      items,
    });
  }
  for (const item of course.items) {
    if (isStandalone(item, course.grading)) {
      rows.push({
        id: item.id,
        name: item.name.trim() || "Item",
        label: item.name,
        weight: item.weight,
        expectedCount: 1,
        dropLowest: 0,
        aggregation: "equal",
        isStandalone: true,
        items: [item],
      });
    }
  }
  // The formulas look categories up by name, so two with the same name need telling apart.
  const used = new Set<string>();
  for (const row of rows) {
    const base = row.name;
    for (let n = 2; used.has(row.name.toLowerCase()); n++) row.name = `${base} (${n})`;
    used.add(row.name.toLowerCase());
  }
  return rows;
}

export type ExportOptions = {
  courses: Course[];
  grades?: GradeRow[];
  priorRecord?: PriorRecord | null;
};

/**
 * Build the Course Manager Excel workbook matching the Grade_Tracker layout
 * with live formulas and cached values from the app's grading engine.
 */
export async function buildGradeTrackerWorkbook({
  courses,
  grades = DEFAULT_4_SCALE,
  priorRecord = null,
}: ExportOptions): Promise<Workbook> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Course Manager";
  wb.created = new Date();

  const usedNames = new Set<string>(["overall", "what i need", "_cm"]);
  const overall = wb.addWorksheet("Overall");
  const whatINeed = wb.addWorksheet("What I Need");

  const inProgress = courses.filter((c) => c.status === "in_progress");
  const sortedScaleAsc = [...grades].sort((a, b) => a.minPercent - b.minPercent);

  // Map courseId -> sheetName for in-progress courses
  const sheetByCourseId = new Map<string, string>();
  for (const c of inProgress) {
    const label = c.code.trim() || c.title.trim() || "Course";
    sheetByCourseId.set(c.id, safeSheetName(label, usedNames));
  }

  // Hidden metadata sheet for exact round-trip imports
  const metaSheet = wb.addWorksheet("_cm", { state: "veryHidden" });
  metaSheet.addRow(["version", 2]);
  // "extra" keeps what the visible sheets have no column for (see `Extra` in import.ts).
  metaSheet.addRow(["kind", "sheet", "ref", "id", "extra"]);

  // Calculate Overall row positions first so course sheets know where the scale table sits.
  const overallHeaderRow = 4;
  const firstCourseRow = 5;
  const lastCourseRow = Math.max(firstCourseRow, firstCourseRow + courses.length - 1);
  const overallSummaryRow = firstCourseRow + Math.max(courses.length, 1);
  const prevTermRow = overallSummaryRow + 1;
  const cumulativeRow = prevTermRow + 1;
  const scaleHeaderRow = cumulativeRow + 2;
  const scaleStartRow = scaleHeaderRow + 1;
  const scaleEndRow = scaleStartRow + sortedScaleAsc.length - 1;
  const scaleRef = `Overall!$A$${scaleStartRow}:$C$${scaleEndRow}`;

  // --- Build each in-progress course sheet ---
  for (const course of inProgress) {
    const sheetName = sheetByCourseId.get(course.id)!;
    const ws = wb.addWorksheet(sheetName);
    const heading = course.code ? `${course.code.toUpperCase()} — ${course.title}` : course.title;
    metaSheet.addRow([
      "course",
      sheetName,
      course.code || course.title,
      course.id,
      JSON.stringify({ name: heading, code: course.code, title: course.title }),
    ]);

    const result = gradeCourseModel(course);
    const catRows = buildCourseCategoryRows(course);
    const schemes = course.grading.schemes.length > 0 ? [CATEGORY_WEIGHTS, ...course.grading.schemes] : [];

    // Header
    ws.getCell("A1").value = heading;
    ws.getCell("A1").font = { bold: true, size: 14 };
    ws.getCell("A2").value = "Blue = inputs | Yellow = grade entry | Black = live formulas";
    ws.getCell("A2").font = { italic: true, size: 10, color: { argb: "FF555555" } };

    // Final-exam & bonus inputs (E5:E8)
    const rule = course.grading.finalExamRule;
    const finalCatRow = catRows.find((r) => r.id === course.grading.finalCategoryId);
    ws.getCell("D5").value = "Final exam min %";
    ws.getCell("E5").value = rule ? rule.minPercent / 100 : null;
    ws.getCell("E5").numFmt = "0.0%";
    ws.getCell("E5").font = { color: { argb: FONT_BLUE } };
    ws.getCell("E5").fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILL_INPUT_BLUE } };

    ws.getCell("D6").value = "Final exam cap %";
    ws.getCell("E6").value = rule && rule.capPercent !== null ? rule.capPercent / 100 : null;
    ws.getCell("E6").numFmt = "0.0%";
    ws.getCell("E6").font = { color: { argb: FONT_BLUE } };
    ws.getCell("E6").fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILL_INPUT_BLUE } };

    ws.getCell("D7").value = "Bonus points %";
    ws.getCell("E7").value = course.grading.bonusPoints / 100;
    ws.getCell("E7").numFmt = "0.0%";
    ws.getCell("E7").font = { color: { argb: FONT_BLUE } };
    ws.getCell("E7").fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILL_INPUT_BLUE } };

    ws.getCell("D8").value = "Final category";
    ws.getCell("E8").value = finalCatRow ? finalCatRow.name : null;
    ws.getCell("E8").font = { color: { argb: FONT_BLUE } };
    ws.getCell("E8").fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILL_INPUT_BLUE } };

    // Categories table starts at row 17
    const catHeaderRow = 17;
    const catHeaders = [
      "Category",
      "Items",
      "Drop lowest",
      "Items kept",
      "Entered",
      "Counted",
      "Average %",
      "Weight",
      "Weight graded",
      "Points earned",
    ];
    schemes.forEach((s, i) => {
      catHeaders.push(i === 0 ? "Scheme 1" : s.name || `Scheme ${i + 1}`);
    });
    catHeaders.forEach((h, i) => {
      const cell = ws.getCell(catHeaderRow, i + 1);
      cell.value = h;
      styleHeaderCell(cell);
    });

    const catFirstRow = catHeaderRow + 1;
    const catLastRow = Math.max(catFirstRow, catFirstRow + catRows.length - 1);
    const catTotalRow = catLastRow + 1;

    // Grades table starts 2 blank rows below category total
    const gradesHeaderRow = catTotalRow + 3;
    const gradeHeaders = [
      "Category",
      "Item",
      "Due date",
      "Points earned",
      "Points possible",
      "Score %",
      "Rank in category",
      "Counted?",
    ];
    gradeHeaders.forEach((h, i) => {
      const cell = ws.getCell(gradesHeaderRow, i + 1);
      cell.value = h;
      styleHeaderCell(cell);
    });

    const gradesFirstRow = gradesHeaderRow + 1;
    const gradeItemsOrdered: Array<{ catName: string; item: GradeItem }> = [];
    for (const cr of catRows) {
      for (const it of cr.items) gradeItemsOrdered.push({ catName: cr.name, item: it });
    }
    const gradesLastRow = Math.max(gradesFirstRow, gradesFirstRow + gradeItemsOrdered.length - 1);

    const catNameRange = `$A$${catFirstRow}:$A$${catLastRow}`;
    const catKeptRange = `$D$${catFirstRow}:$D$${catLastRow}`;
    const gCatRange = `$A$${gradesFirstRow}:$A$${gradesLastRow}`;
    const gEarnedRange = `$D$${gradesFirstRow}:$D$${gradesLastRow}`;
    const gPossRange = `$E$${gradesFirstRow}:$E$${gradesLastRow}`;
    const gScoreRange = `$F$${gradesFirstRow}:$F$${gradesLastRow}`;
    const gRankRange = `$G$${gradesFirstRow}:$G$${gradesLastRow}`;

    // Write Grades rows
    gradeItemsOrdered.forEach(({ catName, item }, idx) => {
      const r = gradesFirstRow + idx;
      metaSheet.addRow([
        "item",
        sheetName,
        String(r),
        item.id,
        JSON.stringify({
          name: item.name,
          kind: item.kind,
          workStatus: item.workStatus,
          percent: item.possible === null,
        }),
      ]);
      ws.getCell(r, 1).value = catName;
      ws.getCell(r, 2).value = item.name;
      const due = parseDateCell(item.dueDate);
      if (due) {
        ws.getCell(r, 3).value = due;
        ws.getCell(r, 3).numFmt = "yyyy-mm-dd";
      }
      const possible = item.possible ?? 100;
      const earnedCell = ws.getCell(r, 4);
      earnedCell.value = item.score;
      earnedCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILL_GRADE_YELLOW } };
      earnedCell.font = { color: { argb: FONT_BLUE } };

      const possCell = ws.getCell(r, 5);
      possCell.value = possible;
      possCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILL_INPUT_BLUE } };
      possCell.font = { color: { argb: FONT_BLUE } };

      const scoreCached = item.score !== null && possible > 0 ? item.score / possible : undefined;
      const scoreCell = ws.getCell(r, 6);
      scoreCell.value = {
        formula: `IF(ISNUMBER(D${r}),IF(E${r}>0,D${r}/E${r},""),"")`,
        result: scoreCached,
      };
      scoreCell.numFmt = "0.0%";

      const rankCell = ws.getCell(r, 7);
      rankCell.value = {
        // Better scores in the category, plus equal ones listed so far: ties get different ranks,
        // in list order like the engine, so "drop lowest" drops the right number of items.
        formula: `IF(ISNUMBER(F${r}),SUMPRODUCT((${gCatRange}=A${r})*ISNUMBER(${gScoreRange})*(${gScoreRange}>F${r}))+SUMPRODUCT(($A$${gradesFirstRow}:$A${r}=A${r})*ISNUMBER($F$${gradesFirstRow}:$F${r})*($F$${gradesFirstRow}:$F${r}=F${r})),"")`,
      };

      const countedCell = ws.getCell(r, 8);
      countedCell.value = {
        formula: `IF(ISNUMBER(G${r}),IF(G${r}<=INDEX(${catKeptRange},MATCH(A${r},${catNameRange},0)),"Yes","Dropped"),"")`,
      };

      for (let c = 1; c <= 8; c++) styleBorderThin(ws.getCell(r, c));
    });

    const avgHelperCol = 10 + schemes.length + 2;
    const shareHelperCol = avgHelperCol + 1;
    if (schemes.length > 0) {
      ws.getCell(catHeaderRow, avgHelperCol).value = "Average or 0";
      ws.getCell(catHeaderRow, shareHelperCol).value = "Share graded";
    }

    // Write Categories rows
    const catResultById = new Map(result.scheme.categories.map((cr) => [cr.categoryId, cr]));
    catRows.forEach((cr, idx) => {
      const r = catFirstRow + idx;
      metaSheet.addRow([
        "category",
        sheetName,
        String(r),
        cr.id,
        JSON.stringify({
          name: cr.name,
          label: cr.label,
          standalone: cr.isStandalone,
          aggregation: cr.aggregation,
          rankWeights: cr.rankWeights,
        }),
      ]);
      const cres = catResultById.get(cr.id);

      ws.getCell(r, 1).value = cr.name;
      ws.getCell(r, 2).value = cr.expectedCount;
      ws.getCell(r, 2).font = { color: { argb: FONT_BLUE } };
      ws.getCell(r, 3).value = cr.dropLowest;
      ws.getCell(r, 3).font = { color: { argb: FONT_BLUE } };

      const keptCached = Math.max(0, cr.expectedCount - cr.dropLowest);
      ws.getCell(r, 4).value = { formula: `MAX(0,B${r}-C${r})`, result: keptCached };

      const enteredCached = cres?.enteredCount ?? 0;
      ws.getCell(r, 5).value = {
        formula: `COUNTIFS(${gCatRange},A${r},${gEarnedRange},">=0")`,
        result: enteredCached,
      };

      const countedCached = Math.min(enteredCached, keptCached);
      ws.getCell(r, 6).value = { formula: `MIN(E${r},D${r})`, result: countedCached };

      const avgCached = cres?.average !== null && cres?.average !== undefined ? cres.average / 100 : undefined;
      const wgCached = (cres?.weightGraded ?? 0) / 100;
      const ptsCached = (cres?.pointsEarned ?? 0) / 100;

      // Average % formula
      let avgFormula: string;
      let ptsFormula: string;
      /** Share of the category's weight that's graded so far. */
      let shareFormula = `IF(D${r}>0,F${r}/D${r},0)`;

      if (cr.rankWeights && cr.rankWeights.length > 0) {
        const rankTotal = cr.rankWeights.reduce((s, w) => s + w, 0);
        const scaled = cr.rankWeights.map((w) => (rankTotal > 0 ? w / rankTotal : 0));
        const ptsTerms = scaled.map(
          (frac, k) =>
            `IF(F${r}>=${k + 1},SUMIFS(${gScoreRange},${gCatRange},A${r},${gRankRange},${k + 1})*H${r}*${frac},0)`,
        );
        shareFormula = scaled.map((frac, k) => `IF(F${r}>=${k + 1},${frac},0)`).join("+");
        ptsFormula = ptsTerms.join("+");
        avgFormula = `IF(I${r}>0,J${r}/I${r},"")`;
      } else if (cr.aggregation === "points") {
        avgFormula = `IF(F${r}>0,IFERROR(SUMIFS(${gEarnedRange},${gCatRange},A${r},${gRankRange},"<="&D${r})/SUMIFS(${gPossRange},${gCatRange},A${r},${gRankRange},"<="&D${r}),""),"")`;
        ptsFormula = `IF(F${r}>0,G${r}*I${r},0)`;
      } else {
        avgFormula = `IF(F${r}>0,SUMIFS(${gScoreRange},${gCatRange},A${r},${gRankRange},"<="&D${r})/F${r},"")`;
        ptsFormula = `IF(F${r}>0,G${r}*I${r},0)`;
      }

      ws.getCell(r, 7).value = { formula: avgFormula, result: avgCached };
      ws.getCell(r, 7).numFmt = "0.0%";

      ws.getCell(r, 8).value = cr.weight / 100;
      ws.getCell(r, 8).numFmt = "0.0%";
      ws.getCell(r, 8).font = { color: { argb: FONT_BLUE } };
      ws.getCell(r, 8).fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILL_INPUT_BLUE } };

      ws.getCell(r, 9).value = { formula: `H${r}*(${shareFormula})`, result: wgCached };
      ws.getCell(r, 9).numFmt = "0.0%";

      ws.getCell(r, 10).value = { formula: ptsFormula, result: ptsCached };
      ws.getCell(r, 10).numFmt = "0.0%";

      schemes.forEach((s, si) => {
        const w = (s.weights as Record<string, number>)[cr.id] ?? cr.weight;
        const cell = ws.getCell(r, 11 + si);
        cell.value = w / 100;
        cell.numFmt = "0.0%";
        cell.font = { color: { argb: FONT_BLUE } };
      });

      // Plain numbers for the scheme formulas, which can't skip blanks. An empty column before them
      // marks where the schemes end for the importer.
      if (schemes.length > 0) {
        ws.getCell(r, avgHelperCol).value = {
          formula: `IF(ISNUMBER(G${r}),G${r},0)`,
          result: avgCached ?? 0,
        };
        ws.getCell(r, shareHelperCol).value = {
          formula: shareFormula,
          result: cr.weight > 0 ? (cres?.weightGraded ?? 0) / cr.weight : 0,
        };
      }

      for (let c = 1; c <= 10 + schemes.length; c++) styleBorderThin(ws.getCell(r, c));
    });

    // Category Total row
    ws.getCell(catTotalRow, 1).value = "Total";
    ws.getCell(catTotalRow, 8).value = {
      formula: `SUM(H${catFirstRow}:H${catLastRow})`,
      result: result.scheme.totalWeight / 100,
    };
    ws.getCell(catTotalRow, 8).numFmt = "0.0%";
    ws.getCell(catTotalRow, 9).value = {
      formula: `SUM(I${catFirstRow}:I${catLastRow})`,
      result: result.weightGraded / 100,
    };
    ws.getCell(catTotalRow, 9).numFmt = "0.0%";
    ws.getCell(catTotalRow, 10).value = {
      formula: `SUM(J${catFirstRow}:J${catLastRow})`,
      result: Math.max(0, result.pointsEarned - course.grading.bonusPoints) / 100,
    };
    ws.getCell(catTotalRow, 10).numFmt = "0.0%";
    for (let c = 1; c <= 10 + schemes.length; c++) {
      const cell = ws.getCell(catTotalRow, c);
      cell.font = { bold: true };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILL_TOTAL } };
      styleBorderThin(cell);
    }

    // Summary block (B5:B13)
    const gradeBeforeCached =
      result.gradeBeforeRules !== null ? result.gradeBeforeRules / 100 : undefined;
    const gradeCached = result.grade !== null ? result.grade / 100 : undefined;
    const wgTotalCached = result.weightGraded / 100;
    const wrTotalCached = result.weightRemaining / 100;
    const ptsTotalCached = result.pointsEarned / 100;
    const finalWrCached = result.finalExam.weightRemaining / 100;

    let beforeRuleFormula = `IF(B8>0,(B10)/B8,"")`;
    if (schemes.length > 0) {
      const rangeOf = (col: number) => `${colLetter(col)}${catFirstRow}:${colLetter(col)}${catLastRow}`;
      const schemeGradeExprs = schemes.map((_s, si) => {
        const col = colLetter(11 + si);
const weights = `${col}${catFirstRow}:${col}${catLastRow}`;
        const averages = rangeOf(avgHelperCol);
        const shares = rangeOf(shareHelperCol);
        return `IF(SUMPRODUCT(${weights},${shares})>0,(SUMPRODUCT(${averages},${weights},${shares})+E7)/SUMPRODUCT(${weights},${shares}),0)`;
      });
      // App rule: first scheme until fully graded, then best of all schemes.
      beforeRuleFormula = `IF(SUM(F${catFirstRow}:F${catLastRow})>=SUM(D${catFirstRow}:D${catLastRow}),MAX(${schemeGradeExprs.join(",")}),${schemeGradeExprs[0]})`;
    }

    const summaryLabels: Array<[number, string, import("exceljs").CellValue, string | null]> = [
      [
        5,
        "Current grade",
        {
          formula: `IF(B13="","",IF(AND(ISNUMBER(E5),B12="Below min"),IF(ISNUMBER(E6),MIN(B13,E6),0),B13))`,
          result: gradeCached,
        },
        "0.0%",
      ],
      [
        6,
        "Letter grade",
        {
          formula: `IF(ISNUMBER(B5),VLOOKUP(B5*100,${scaleRef},2,TRUE),"")`,
        },
        null,
      ],
      [
        7,
        "GPA points",
        {
          formula: `IF(ISNUMBER(B5),VLOOKUP(B5*100,${scaleRef},3,TRUE),"")`,
        },
        "0.0",
      ],
      [
        8,
        "Weight graded",
        { formula: `I${catTotalRow}`, result: wgTotalCached },
        "0.0%",
      ],
      [
        9,
        "Weight remaining",
        { formula: `MAX(0,H${catTotalRow}-B8)`, result: wrTotalCached },
        "0.0%",
      ],
      [
        10,
        "Points earned",
        { formula: `J${catTotalRow}+E7`, result: ptsTotalCached },
        "0.0%",
      ],
      [
        11,
        "Final weight to come",
        {
          formula: `IF(E8="",0,IFERROR(INDEX(H${catFirstRow}:H${catLastRow},MATCH(E8,A${catFirstRow}:A${catLastRow},0))-INDEX(I${catFirstRow}:I${catLastRow},MATCH(E8,A${catFirstRow}:A${catLastRow},0)),0))`,
          result: finalWrCached,
        },
        "0.0%",
      ],
      [
        12,
        "Final-exam rule",
        {
          formula: `IF(OR(E5="",E8=""),"No rule",IF(IFERROR(INDEX(G${catFirstRow}:G${catLastRow},MATCH(E8,A${catFirstRow}:A${catLastRow},0)),"")="","Not entered",IF(INDEX(G${catFirstRow}:G${catLastRow},MATCH(E8,A${catFirstRow}:A${catLastRow},0))<E5,"Below min","Met")))`,
          result:
            result.finalExam.status === "no_rule"
              ? "No rule"
              : result.finalExam.status === "not_entered"
                ? "Not entered"
                : result.finalExam.status === "below_minimum"
                  ? "Below min"
                  : "Met",
        },
        null,
      ],
      [
        13,
        "Grade before rule",
        { formula: beforeRuleFormula, result: gradeBeforeCached },
        "0.0%",
      ],
    ];

    summaryLabels.forEach(([row, label, value, fmt]) => {
      const lc = ws.getCell(row, 1);
      lc.value = label;
      lc.font = { bold: true };
      const vc = ws.getCell(row, 2);
      vc.value = value;
      if (fmt) vc.numFmt = fmt;
      if (row === 5) vc.font = { bold: true };
      styleBorderThin(lc);
      styleBorderThin(vc);
    });

    ws.columns = [
      { width: 24 },
      { width: 26 },
      { width: 13 },
      { width: 16 },
      { width: 15 },
      { width: 12 },
      { width: 16 },
      { width: 12 },
      { width: 14 },
      { width: 14 },
      ...schemes.map(() => ({ width: 14 })),
    ];
    if (schemes.length > 0) {
      ws.getColumn(avgHelperCol).hidden = true;
      ws.getColumn(shareHelperCol).hidden = true;
    }
  }

  // --- Overall sheet ---
  overall.getCell("A1").value = "Grade Tracker — Course Manager";
  overall.getCell("A1").font = { bold: true, size: 15 };
  overall.getCell("A2").value = "Blue = inputs | Yellow = grade entry | Green = from course tab | Black = formulas";
  overall.getCell("A2").font = { italic: true, size: 10, color: { argb: "FF555555" } };

  const overallHeaders = [
    "Course",
    "Title",
    "Credits",
    "Current grade",
    "Letter",
    "GPA points",
    "Weight graded",
    "Final exam rule",
    "Credits counted",
    "Quality points",
    "Credit-weighted %",
    "Pass/Fail",
    "Pass/Fail status",
  ];
  overallHeaders.forEach((h, i) => {
    const cell = overall.getCell(overallHeaderRow, i + 1);
    cell.value = h;
    styleHeaderCell(cell);
  });

  courses.forEach((c, idx) => {
    const r = firstCourseRow + idx;
    const sheetName = sheetByCourseId.get(c.id);
    const res = c.status === "in_progress" ? gradeCourseModel(c) : null;
    const pctVal = c.status === "completed" ? c.finalPercent : (res?.grade ?? null);

    overall.getCell(r, 1).value = c.code || c.title;
    overall.getCell(r, 2).value = c.title;
    overall.getCell(r, 3).value = c.creditHours;
    overall.getCell(r, 3).font = { color: { argb: FONT_BLUE } };

    if (sheetName) {
      const ref = quoteSheet(sheetName);
      const gc = overall.getCell(r, 4);
      gc.value = { formula: `${ref}!B5`, result: pctVal !== null ? pctVal / 100 : undefined };
      gc.numFmt = "0.0%";
      gc.font = { color: { argb: FONT_GREEN } };

      const wgc = overall.getCell(r, 7);
      wgc.value = { formula: `${ref}!B8`, result: (res?.weightGraded ?? 0) / 100 };
      wgc.numFmt = "0.0%";
      wgc.font = { color: { argb: FONT_GREEN } };

      const frc = overall.getCell(r, 8);
      frc.value = { formula: `${ref}!B12` };
      frc.font = { color: { argb: FONT_GREEN } };
    } else {
      const gc = overall.getCell(r, 4);
      gc.value = pctVal !== null ? pctVal / 100 : null;
      gc.numFmt = "0.0%";
      gc.fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILL_GRADE_YELLOW } };
      gc.font = { color: { argb: FONT_BLUE } };

      overall.getCell(r, 7).value = c.status === "completed" ? 1 : 0;
      overall.getCell(r, 7).numFmt = "0.0%";
      overall.getCell(r, 8).value = c.status === "completed" ? "Completed" : "Planned";
    }

    overall.getCell(r, 5).value = { formula: `IF(ISNUMBER(D${r}),VLOOKUP(D${r}*100,${scaleRef},2,TRUE),"")` };
    overall.getCell(r, 6).value = { formula: `IF(ISNUMBER(D${r}),VLOOKUP(D${r}*100,${scaleRef},3,TRUE),"")` };
    overall.getCell(r, 6).numFmt = "0.0";
    overall.getCell(r, 9).value = { formula: `IF(OR(L${r}="Yes",NOT(ISNUMBER(D${r}))),0,C${r})` };
    overall.getCell(r, 10).value = { formula: `IF(I${r}>0,I${r}*F${r},0)` };
    overall.getCell(r, 10).numFmt = "0.00";
    overall.getCell(r, 11).value = { formula: `IF(I${r}>0,I${r}*D${r},0)` };
    overall.getCell(r, 11).numFmt = "0.0%";
    overall.getCell(r, 12).value = c.passFail ? "Yes" : "No";
    overall.getCell(r, 12).font = { color: { argb: FONT_BLUE } };
    overall.getCell(r, 13).value = {
      formula: `IF(L${r}="Yes",IF(ISNUMBER(D${r}),IF(D${r}>=0.5,"CR","NCR"),"Pending"),"")`,
    };

    for (let col = 1; col <= 13; col++) styleBorderThin(overall.getCell(r, col));
  });

  // Overall, Previous Terms, Cumulative rows
  overall.getCell(overallSummaryRow, 1).value = "Overall";
  overall.getCell(overallSummaryRow, 3).value = { formula: `SUM(C${firstCourseRow}:C${lastCourseRow})` };
  overall.getCell(overallSummaryRow, 4).value = {
    formula: `IF(I${overallSummaryRow}>0,K${overallSummaryRow}/I${overallSummaryRow},"")`,
  };
  overall.getCell(overallSummaryRow, 4).numFmt = "0.0%";
  overall.getCell(overallSummaryRow, 6).value = {
    formula: `IF(I${overallSummaryRow}>0,J${overallSummaryRow}/I${overallSummaryRow},"")`,
  };
  overall.getCell(overallSummaryRow, 6).numFmt = "0.00";
  overall.getCell(overallSummaryRow, 9).value = { formula: `SUM(I${firstCourseRow}:I${lastCourseRow})` };
  overall.getCell(overallSummaryRow, 10).value = { formula: `SUM(J${firstCourseRow}:J${lastCourseRow})` };
  overall.getCell(overallSummaryRow, 11).value = { formula: `SUM(K${firstCourseRow}:K${lastCourseRow})` };
  for (let col = 1; col <= 13; col++) {
    const cell = overall.getCell(overallSummaryRow, col);
    cell.font = { bold: true };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILL_TOTAL } };
    styleBorderThin(cell);
  }

  overall.getCell(prevTermRow, 1).value = "Previous terms";
  overall.getCell(prevTermRow, 3).value = priorRecord ? priorRecord.credits : null;
  overall.getCell(prevTermRow, 3).fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILL_INPUT_BLUE } };
  overall.getCell(prevTermRow, 3).font = { color: { argb: FONT_BLUE } };
  overall.getCell(prevTermRow, 6).value = priorRecord ? priorRecord.gpa : null;
  overall.getCell(prevTermRow, 6).numFmt = "0.00";
  overall.getCell(prevTermRow, 6).fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILL_INPUT_BLUE } };
  overall.getCell(prevTermRow, 6).font = { color: { argb: FONT_BLUE } };
  overall.getCell(prevTermRow, 9).value = { formula: `IF(ISNUMBER(C${prevTermRow}),C${prevTermRow},0)` };
  overall.getCell(prevTermRow, 10).value = {
    formula: `IF(AND(ISNUMBER(C${prevTermRow}),ISNUMBER(F${prevTermRow})),C${prevTermRow}*F${prevTermRow},0)`,
  };

  overall.getCell(cumulativeRow, 1).value = "Cumulative";
  overall.getCell(cumulativeRow, 9).value = { formula: `I${overallSummaryRow}+I${prevTermRow}` };
  overall.getCell(cumulativeRow, 10).value = { formula: `J${overallSummaryRow}+J${prevTermRow}` };
  overall.getCell(cumulativeRow, 6).value = {
    formula: `IF(I${cumulativeRow}>0,J${cumulativeRow}/I${cumulativeRow},"")`,
  };
  overall.getCell(cumulativeRow, 6).numFmt = "0.00";
  for (let col = 1; col <= 13; col++) overall.getCell(cumulativeRow, col).font = { bold: true };

  // Grade scale table (ascending for VLOOKUP)
  ["Minimum %", "Letter", "GPA points"].forEach((h, i) => {
    const cell = overall.getCell(scaleHeaderRow, i + 1);
    cell.value = h;
    styleHeaderCell(cell);
  });
  sortedScaleAsc.forEach((row, idx) => {
    const r = scaleStartRow + idx;
    overall.getCell(r, 1).value = row.minPercent;
    overall.getCell(r, 2).value = row.letter;
    overall.getCell(r, 3).value = row.gpaPoints;
  });

  overall.columns = [
    { width: 16 },
    { width: 28 },
    { width: 10 },
    { width: 14 },
    { width: 10 },
    { width: 12 },
    { width: 14 },
    { width: 15 },
    { width: 15 },
    { width: 14 },
    { width: 16 },
    { width: 11 },
    { width: 15 },
  ];

  // --- What I Need sheet ---
  whatINeed.getCell("A1").value = "What Do I Need?";
  whatINeed.getCell("A1").font = { bold: true, size: 15 };
  whatINeed.getCell("A3").value = "Course";
  whatINeed.getCell("B3").value = courses[0] ? courses[0].code || courses[0].title : "";
  whatINeed.getCell("B3").fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILL_INPUT_BLUE } };
  whatINeed.getCell("B3").font = { color: { argb: FONT_BLUE } };

  whatINeed.getCell("A4").value = "Target %";
  whatINeed.getCell("B4").value = 0.85;
  whatINeed.getCell("B4").numFmt = "0.0%";
  whatINeed.getCell("B4").fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILL_INPUT_BLUE } };
  whatINeed.getCell("B4").font = { color: { argb: FONT_BLUE } };

  if (courses.length > 0) {
    whatINeed.getCell("B3").dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [`=Overall!$A$${firstCourseRow}:$A$${lastCourseRow}`],
    };
  }

  const courseRange = `Overall!$A$${firstCourseRow}:$A$${lastCourseRow}`;
  const gradeRange = `Overall!$D$${firstCourseRow}:$D$${lastCourseRow}`;
  const wgRange = `Overall!$G$${firstCourseRow}:$G$${lastCourseRow}`;

  whatINeed.getCell("A6").value = "Current grade";
  whatINeed.getCell("B6").value = { formula: `IFERROR(INDEX(${gradeRange},MATCH(B3,${courseRange},0)),"")` };
  whatINeed.getCell("B6").numFmt = "0.0%";

  whatINeed.getCell("A7").value = "Weight graded";
  whatINeed.getCell("B7").value = { formula: `IFERROR(INDEX(${wgRange},MATCH(B3,${courseRange},0)),"")` };
  whatINeed.getCell("B7").numFmt = "0.0%";

  whatINeed.getCell("A8").value = "Weight remaining";
  whatINeed.getCell("B8").value = { formula: `IF(ISNUMBER(B7),MAX(0,1-B7),"")` };
  whatINeed.getCell("B8").numFmt = "0.0%";

  whatINeed.getCell("A9").value = "Needed on remaining";
  whatINeed.getCell("B9").value = { formula: `IF(AND(ISNUMBER(B6),ISNUMBER(B7),B8>0),(B4-B6*B7)/B8,"")` };
  whatINeed.getCell("B9").numFmt = "0.0%";

  // By-letter table
  const descScale = [...grades].sort((a, b) => b.minPercent - a.minPercent);
  ["Letter", "Target %", "Needed on remaining"].forEach((h, i) => {
    const cell = whatINeed.getCell(12, i + 1);
    cell.value = h;
    styleHeaderCell(cell);
  });
  descScale.forEach((row, idx) => {
    const r = 13 + idx;
    whatINeed.getCell(r, 1).value = row.letter;
    whatINeed.getCell(r, 2).value = row.minPercent / 100;
    whatINeed.getCell(r, 2).numFmt = "0.0%";
    whatINeed.getCell(r, 3).value = { formula: `IF(AND(ISNUMBER($B$6),ISNUMBER($B$7),$B$8>0),(B${r}-$B$6*$B$7)/$B$8,"")` };
    whatINeed.getCell(r, 3).numFmt = "0.0%";
  });

  whatINeed.columns = [{ width: 24 }, { width: 18 }, { width: 22 }];

  return wb;
}

/** Browser helper: build the workbook and trigger a download. */
export async function downloadGradeTrackerExcel(options: ExportOptions, fileName = "Grade_Tracker.xlsx") {
  const wb = await buildGradeTrackerWorkbook(options);
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
