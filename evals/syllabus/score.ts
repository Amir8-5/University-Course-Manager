import { toGradingCourse } from "@/lib/grading/course";
import { gradeCourse } from "@/lib/grading/engine";
import type { ExtractedComponent, Extraction } from "@/lib/syllabus/schema";
import { singular, toCourseImport, type CourseImport } from "@/lib/syllabus/to-course";
import type { GradeItem } from "@/lib/types";

/** A grade within this many percentage points of the syllabus counts as right. */
export const GRADE_TOLERANCE = 0.5;
/** A component weight within this many points counts as right. */
const WEIGHT_TOLERANCE = 0.25;
/** Names must share more than half their words to match, so "Final exam" isn't "Midterm exam". */
const MIN_SIMILARITY = 0.5;

export type CaseScore = {
  components: { expected: number; extracted: number; matched: number; precision: number; recall: number; f1: number };
  /** Share of expected components found with the right weight. */
  weights: number;
  /** Share of matched components with the right count, drops and weights by rank. */
  structure: number;
  /** Final exam and its rule; null when the syllabus has neither and none was found. */
  finalRule: boolean | null;
  /** Alternative weightings; null when the syllabus has none and none were found. */
  schemes: boolean | null;
  /** Largest gap between the course grade from the syllabus and from the extraction, in points. */
  gradeError: number;
  pass: boolean;
  problems: string[];
};

const STOP_WORDS = new Set(["the", "of", "and", "a", "an", "in", "on", "for", "to", "weekly", "online", "class", "term", "course", "total", "graded"]);

function tokens(name: string): Set<string> {
  const words = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !/^\d+$/.test(w) && !STOP_WORDS.has(w));
  return new Set(words.map((w) => singular(w)));
}

/** How alike two component names are, 0–1: shared words over the shorter name's words. */
export function similarity(a: string, b: string): number {
  const x = tokens(a);
  const y = tokens(b);
  if (x.size === 0 || y.size === 0) return a.trim().toLowerCase() === b.trim().toLowerCase() ? 1 : 0;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return shared / Math.min(x.size, y.size);
}

type Named = { name: string; aliases?: string[] };
const nameSimilarity = (expected: Named, name: string) =>
  Math.max(...[expected.name, ...(expected.aliases ?? [])].map((n) => similarity(n, name)));
const near = (a: number, b: number, tolerance = WEIGHT_TOLERANCE) => Math.abs(a - b) <= tolerance;

/** One-to-one matches, best first: similar names, and the same weight breaks ties. */
function matchOneToOne(expected: (ExtractedComponent & Named)[], extracted: ExtractedComponent[]): Map<number, number> {
  const pairs: { e: number; x: number; score: number }[] = [];
  expected.forEach((e, ei) =>
    extracted.forEach((x, xi) => {
      const sim = nameSimilarity(e, x.name);
      if (sim > MIN_SIMILARITY) pairs.push({ e: ei, x: xi, score: sim + (near(e.weight, x.weight) ? 0.5 : 0) });
    }),
  );
  pairs.sort((a, b) => b.score - a.score);
  const byExpected = new Map<number, number>();
  const used = new Set<number>();
  for (const p of pairs) {
    if (byExpected.has(p.e) || used.has(p.x)) continue;
    byExpected.set(p.e, p.x);
    used.add(p.x);
  }
  return byExpected;
}

/** The expected component closest to `name`, if any is close enough; a matching weight breaks ties. */
function closest(expected: (ExtractedComponent & Named)[], name: string, weight?: number): number | null {
  let best: number | null = null;
  let bestScore = 0;
  for (let i = 0; i < expected.length; i++) {
    const sim = nameSimilarity(expected[i], name);
    if (sim <= MIN_SIMILARITY) continue;
    const score = sim + (weight !== undefined && near(expected[i].weight, weight) ? 0.01 : 0);
    if (score > bestScore) {
      best = i;
      bestScore = score;
    }
  }
  return best;
}

/** A deterministic score in [35, 100] for item `j` of expected component `c` under pattern `p`. */
function patternScore(p: number, c: number, j: number): number {
  let h = 2166136261;
  for (const ch of `${p}:${c}:${j}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return 35 + ((h >>> 0) % 66);
}

const key = (name: string) => name.toLowerCase().replace(/\s+/g, " ").trim();

/** Each component's items in an import, in order, found by name. Empty categories get one item, so they still count. */
function itemsByComponent(imported: CourseImport, components: ExtractedComponent[]): GradeItem[][] {
  const seen = new Set<string>();
  return components.map((c) => {
    const k = key(c.name);
    if (!k || seen.has(k)) return [];
    seen.add(k);
    const category = imported.categories.find((cat) => key(cat.name) === k);
    if (!category) return imported.items.filter((i) => i.categoryId === null && key(i.name) === k);
    const items = imported.items.filter((i) => i.categoryId === category.id);
    if (items.length > 0) return items;
    const filler: GradeItem = { id: `${category.id}-filler`, kind: "other", name: "", score: null, weight: 0, categoryId: category.id, possible: null, dueDate: null, workStatus: "todo" };
    imported.items.push(filler);
    return [filler];
  });
}

function grade(imported: CourseImport, scores: Map<string, number>): number {
  const { categories, schemes, finalCategoryId, finalExamRule } = imported;
  const items = imported.items.map((i) => ({ ...i, score: scores.get(i.id) ?? 75 }));
  const r = gradeCourse(toGradingCourse({ grading: { categories, schemes, finalCategoryId, finalExamRule, bonusPoints: 0 }, items }));
  return r.failsCourse ? 0 : (r.grade ?? 0);
}

let seq = 0;
const nextId = () => `00000000-0000-4000-8000-${(seq++).toString(16).padStart(12, "0")}`;

/** Scores an extraction against the expected one for the same syllabus. */
export function scoreExtraction(expected: Extraction, aliases: Record<string, string[]>, extracted: Extraction): CaseScore {
  const exp = expected.components.map((c) => ({ ...c, aliases: aliases[c.name] ?? [] }));
  const got = extracted.components;
  const problems: string[] = [];

  // Components, weights and structure.
  const matches = matchOneToOne(exp, got);
  let rightWeight = 0;
  let rightStructure = 0;
  exp.forEach((e, ei) => {
    const xi = matches.get(ei);
    if (xi === undefined) return void problems.push(`missing: ${e.name} (${e.weight}%)`);
    const x = got[xi];
    if (near(e.weight, x.weight)) rightWeight++;
    else problems.push(`${e.name}: weight ${x.weight}, expected ${e.weight}`);
    const rank = (c: ExtractedComponent) => JSON.stringify(c.weightsByRank && new Set(c.weightsByRank).size > 1 ? c.weightsByRank : null);
    const wrong = [
      (x.count ?? 1) !== (e.count ?? 1) && `count ${x.count}, expected ${e.count}`,
      x.dropLowest !== e.dropLowest && `drops ${x.dropLowest}, expected ${e.dropLowest}`,
      rank(x) !== rank(e) && `weights by rank ${rank(x)}, expected ${rank(e)}`,
    ].filter(Boolean);
    if (wrong.length === 0) rightStructure++;
    else problems.push(`${e.name}: ${wrong.join("; ")}`);
  });
  const matchedX = new Set(matches.values());
  got.forEach((x, xi) => {
    if (!matchedX.has(xi)) problems.push(`extra: ${x.name} (${x.weight}%)`);
  });
  const matched = matches.size;
  const precision = got.length ? matched / got.length : exp.length ? 0 : 1;
  const recall = exp.length ? matched / exp.length : 1;

  // Each extracted component's closest expected one; several may share one (v1's "Quiz 1", "Quiz 2", …).
  const toExpected = got.map((x) => closest(exp, x.name, x.weight));
  const ef = expected.finalExam;
  const finalC = ef ? exp.findIndex((c) => key(c.name) === key(ef.component)) : -1;

  // Final exam and its rule.
  let finalRule: boolean | null = null;
  if (ef || extracted.finalExam) {
    const xf = extracted.finalExam;
    finalRule =
      !!ef &&
      !!xf &&
      closest(exp, xf.component) === finalC &&
      (ef.minimumPercent ?? 0) === (xf.minimumPercent ?? 0) &&
      (ef.minimumPercent === null || (ef.belowMinimum ?? "fail") === (xf.belowMinimum ?? "fail")) &&
      (ef.belowMinimum !== "cap" || ef.capPercent === xf.capPercent);
    if (!finalRule) problems.push(`final exam: got ${JSON.stringify(xf)}, expected ${JSON.stringify(ef)}`);
  }

  // Alternative weightings, compared through the component matches.
  let schemes: boolean | null = null;
  if (expected.alternativeWeightings.length || extracted.alternativeWeightings.length) {
    const asExpected = (alt: Extraction["alternativeWeightings"][number], side: "e" | "x") =>
      alt.weights
        .map((w) => {
          const own = got.findIndex((c) => key(c.name) === key(w.component));
          const i = side === "e" ? exp.findIndex((c) => key(c.name) === key(w.component)) : own >= 0 ? toExpected[own] : closest(exp, w.component);
          return `${i ?? "?"}=${Math.round(w.weight * 4) / 4}`;
        })
        .filter((s) => {
          const [i, w] = s.split("=");
          return i === "?" || Math.abs(Number(w) - (exp[Number(i)]?.weight ?? -1)) > WEIGHT_TOLERANCE;
        })
        .sort()
        .join(",");
    const want = expected.alternativeWeightings.map((a) => asExpected(a, "e")).sort();
    const have = extracted.alternativeWeightings.map((a) => asExpected(a, "x")).filter(Boolean).sort();
    schemes = JSON.stringify(want) === JSON.stringify(have);
    if (!schemes) problems.push(`alternative weightings: got ${JSON.stringify(have)}, expected ${JSON.stringify(want)}`);
  }

  // The same scores through both: does the course grade come out the same?
  seq = 0;
  const e = toCourseImport(expected, nextId);
  const x = toCourseImport(extracted, nextId);
  const eItems = itemsByComponent(e, expected.components);
  const xItems = itemsByComponent(x, got);
  let gradeError = 0;
  for (let p = 0; p < 3; p++) {
    const score = (c: number, j: number) => (p === 2 && c === finalC ? 30 : patternScore(p, c, j));
    const scores = new Map<string, number>();
    eItems.forEach((items, c) => items.forEach((item, j) => scores.set(item.id, score(c, j))));
    const nextIndex = new Map<number, number>();
    xItems.forEach((items, xi) => {
      const c = toExpected[xi];
      for (const item of items) {
        if (c === null) continue;
        const j = nextIndex.get(c) ?? 0;
        nextIndex.set(c, j + 1);
        scores.set(item.id, score(c, j));
      }
    });
    gradeError = Math.max(gradeError, Math.abs(grade(e, scores) - grade(x, scores)));
  }
  gradeError = Math.round(gradeError * 100) / 100;
  if (gradeError > GRADE_TOLERANCE) problems.push(`course grade off by up to ${gradeError} points`);

  return {
    components: {
      expected: exp.length,
      extracted: got.length,
      matched,
      precision,
      recall,
      f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0,
    },
    weights: exp.length ? rightWeight / exp.length : 1,
    structure: matched ? rightStructure / matched : 1,
    finalRule,
    schemes,
    gradeError,
    pass: gradeError <= GRADE_TOLERANCE,
    problems,
  };
}
