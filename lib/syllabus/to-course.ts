import { defaultCategoryWeight } from "../grading/engine";
import type { Category } from "../grading/types";
import type { CourseGrading, GradeItem, GradeItemKind } from "../types";
import type { Extraction } from "./schema";

/** A syllabus's grading scheme as categories, items and rules, ready to import into a course. */
export type CourseImport = {
  categories: Category[];
  items: GradeItem[];
  schemes: CourseGrading["schemes"];
  finalCategoryId: string | null;
  finalExamRule: CourseGrading["finalExamRule"];
  /** Things to check before importing. */
  warnings: string[];
  /** Grading rules from the syllabus that the import can't express. */
  notes: string[];
};

const MAX_COMPONENTS = 60;
const MAX_ITEMS_PER_CATEGORY = 40;
/** The app allows 10 schemes, and the listed weights count as one. */
const MAX_SCHEMES = 9;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const round2 = (n: number) => Math.round(n * 100) / 100;
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
const key = (name: string) => name.toLowerCase().replace(/\s+/g, " ").trim();

function percent(n: number): number {
  return Number.isFinite(n) ? round2(Math.min(100, Math.max(0, n))) : 0;
}

function wholeNumber(n: number | null): number | null {
  return n !== null && Number.isFinite(n) && n >= 0 ? Math.min(500, Math.round(n)) : null;
}

function validDate(s: string | null | undefined): string | null {
  if (!s || !DATE.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s) ? s : null;
}

/** "Quizzes" → "Quiz", "Weekly labs" → "Weekly lab", "Tests (4)" → "Test". */
export function singular(name: string): string {
  const base = name.replace(/\s*\([^)]*\)\s*$/, "").trim();
  if (/zzes$/i.test(base)) return base.slice(0, -3);
  if (/ies$/i.test(base)) return `${base.slice(0, -3)}y`;
  if (/(ss|sh|ch|x)es$/i.test(base)) return base.slice(0, -2);
  if (/[^s]s$/i.test(base)) return base.slice(0, -1);
  return base;
}

function newItem(fields: Pick<GradeItem, "id" | "kind" | "name"> & Partial<GradeItem>): GradeItem {
  const score = fields.score ?? null;
  return {
    score: null,
    weight: 0,
    categoryId: null,
    possible: null,
    dueDate: null,
    workStatus: score !== null ? "graded" : "todo",
    ...fields,
  };
}

/**
 * Turns what the model read from a syllabus into categories, items and rules.
 *
 * A component with several items, drops or weights by rank becomes a
 * category with one item per expected item; anything else becomes an item
 * weighted on its own. Out-of-range numbers are clamped, and references to
 * components that don't exist are dropped with a warning, so the result
 * always passes the app's validation.
 */
export function toCourseImport(extraction: Extraction, newId: () => string = () => crypto.randomUUID()): CourseImport {
  const warnings: string[] = [];
  const categories: Category[] = [];
  const items: GradeItem[] = [];
  const ids = new Map<string, string>();
  const weights = new Map<string, number>();

  for (const raw of extraction.components.slice(0, MAX_COMPONENTS)) {
    const name = raw.name.trim().slice(0, 255);
    if (!name) continue;
    if (ids.has(key(name))) warnings.push(`"${name}" appears twice; check both.`);
    const kind: GradeItemKind = raw.kind;
    const weight = percent(raw.weight);
    const listed = raw.items.slice(0, MAX_ITEMS_PER_CATEGORY);
    const count = wholeNumber(raw.count) ?? (listed.length > 0 ? listed.length : null);
    let dropLowest = wholeNumber(raw.dropLowest) ?? 0;
    if (count !== null && dropLowest >= count) {
      warnings.push(`${name}: can't drop ${dropLowest} of ${count}, so nothing is dropped.`);
      dropLowest = 0;
    }
    const byRank = raw.weightsByRank?.length ? raw.weightsByRank.slice(0, 50).map(percent) : null;
    const rank = byRank && byRank.some((w) => w !== byRank[0]) ? byRank : null; // equal weights are the default

    const id = newId();
    if (!ids.has(key(name))) ids.set(key(name), id);

    if ((count ?? 1) > 1 || dropLowest > 0 || rank) {
      const category: Category = { id, name, weight };
      if (dropLowest > 0) category.dropLowest = dropLowest;
      if (count !== null) category.expectedCount = count;
      if (rank) {
        category.rankWeights = rank;
        const total = round2(sum(rank));
        if (Math.abs(total - weight) > 0.5) warnings.push(`${name}: weights by rank add up to ${total}%, not ${weight}%.`);
      }
      categories.push(category);
      weights.set(id, defaultCategoryWeight(category));

      const n = Math.min(count ?? listed.length, MAX_ITEMS_PER_CATEGORY);
      if (count === null) warnings.push(`${name}: the syllabus doesn't say how many there are, so add them as they come.`);
      else if (count > n) warnings.push(`${name}: only the first ${n} of ${count} items were added.`);
      for (let i = 0; i < n; i++) {
        const given = listed[i];
        items.push(
          newItem({
            id: newId(),
            kind,
            name: given?.name.trim().slice(0, 255) || `${singular(name)} ${i + 1}`,
            categoryId: id,
            dueDate: validDate(given?.dueDate),
          }),
        );
      }
    } else {
      items.push(newItem({ id, kind, name, weight, dueDate: validDate(listed[0]?.dueDate) }));
      weights.set(id, weight);
    }
  }

  /** A component by name: exact first, then the one name that contains the other. */
  const lookup = (name: string): string | null => {
    const k = key(name);
    if (ids.has(k)) return ids.get(k)!;
    const near = [...ids.entries()].filter(([n]) => n.includes(k) || k.includes(n));
    return near.length === 1 ? near[0][1] : null;
  };

  let finalCategoryId: string | null = null;
  let finalExamRule: CourseGrading["finalExamRule"] = null;
  const final = extraction.finalExam;
  if (final) {
    finalCategoryId = lookup(final.component);
    if (finalCategoryId === null) {
      warnings.push(`The final exam ("${final.component}") isn't one of the components, so no final-exam rule was set.`);
    } else if (final.minimumPercent !== null && final.minimumPercent > 0) {
      const minPercent = percent(final.minimumPercent);
      if (final.belowMinimum !== "cap") {
        finalExamRule = { minPercent, capPercent: null };
        if (final.belowMinimum === null) warnings.push(`Assumed a final below ${minPercent}% fails the course.`);
      } else if (final.capPercent === null) {
        warnings.push("The syllabus caps the grade below the final's minimum, but the cap wasn't found. Set it under Grading rules.");
      } else {
        finalExamRule = { minPercent, capPercent: percent(final.capPercent) };
      }
    }
  }

  const schemes: CourseGrading["schemes"] = [];
  for (const alt of extraction.alternativeWeightings) {
    const altWeights: Record<string, number> = {};
    for (const w of alt.weights) {
      const id = lookup(w.component);
      if (id === null) warnings.push(`"${alt.name}" mentions "${w.component}", which isn't a component, so it was left out.`);
      else altWeights[id] = percent(w.weight);
    }
    // An alternative identical to the listed weights adds nothing.
    if (!Object.entries(altWeights).some(([id, w]) => Math.abs(w - (weights.get(id) ?? 0)) > 0.005)) continue;
    if (schemes.length === MAX_SCHEMES) {
      warnings.push(`Only the first ${MAX_SCHEMES} alternative weightings were kept.`);
      break;
    }
    schemes.push({ id: newId(), name: alt.name.trim().slice(0, 255) || `Weighting ${schemes.length + 2}`, weights: altWeights });
  }

  if (weights.size === 0) {
    warnings.push("No graded components were found. Try the pages with the grading scheme, or paste that part as text.");
  } else {
    const total = round2(sum([...weights.values()]));
    if (Math.abs(total - 100) > 0.5) warnings.push(`Weights add up to ${total}%, not 100%.`);
  }

  const notes = extraction.notes.map((n) => n.trim().slice(0, 500)).filter(Boolean).slice(0, 20);
  return { categories, items, schemes, finalCategoryId, finalExamRule, warnings, notes };
}
