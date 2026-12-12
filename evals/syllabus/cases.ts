import "@/lib/polyfills";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { ExtractionSchema, type Extraction } from "@/lib/syllabus/schema";

/** Committed cases: syllabi written for the evals. */
export const CASES_DIR = path.join(__dirname, "cases");
/** Real syllabi stay out of the repo (copyright, instructors' details); this folder is gitignored. */
export const LOCAL_DIR = path.join(__dirname, "local");

const ExpectedFile = z.object({
  title: z.string(),
  tags: z.array(z.string()).default([]),
  /** Other names a component may fairly be given, e.g. "Term tests" for "Midterms". */
  aliases: z.record(z.string(), z.array(z.string())).default({}),
  expected: ExtractionSchema,
});

export type EvalCase = {
  id: string;
  title: string;
  local: boolean;
  tags: string[];
  aliases: Record<string, string[]>;
  expected: Extraction;
  text: string;
};

const exists = (p: string) => stat(p).then(() => true, () => false);

/** The syllabus as the app would see it: text as is, a PDF through pdf-parse like the upload route. */
async function syllabusText(dir: string): Promise<string> {
  for (const name of ["syllabus.txt", "syllabus.md"]) {
    if (await exists(path.join(dir, name))) return (await readFile(path.join(dir, name), "utf8")).trim();
  }
  const pdf = path.join(dir, "syllabus.pdf");
  if (await exists(pdf)) {
    const { PDFParse } = await import("pdf-parse");
    return (await new PDFParse({ data: new Uint8Array(await readFile(pdf)) }).getText()).text.trim();
  }
  throw new Error(`${dir} has no syllabus.txt, syllabus.md or syllabus.pdf`);
}

/** Ground truth has to be consistent with itself, or every score against it is noise. */
function checkExpected(id: string, e: Extraction) {
  const names = new Set(e.components.map((c) => c.name));
  const missing = [
    ...(e.finalExam && !names.has(e.finalExam.component) ? [e.finalExam.component] : []),
    ...e.alternativeWeightings.flatMap((a) => a.weights.map((w) => w.component).filter((n) => !names.has(n))),
  ];
  if (missing.length) throw new Error(`${id}: expected.json refers to unknown components: ${missing.join(", ")}`);
  const total = e.components.reduce((s, c) => s + c.weight, 0);
  if (Math.abs(total - 100) > 0.01) throw new Error(`${id}: expected weights add up to ${total}, not 100`);
}

async function loadDir(dir: string, local: boolean): Promise<EvalCase[]> {
  if (!(await exists(dir))) return [];
  const ids = (await readdir(dir, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  return Promise.all(
    ids.map(async (id) => {
      const caseDir = path.join(dir, id);
      const file = ExpectedFile.parse(JSON.parse(await readFile(path.join(caseDir, "expected.json"), "utf8")));
      checkExpected(id, file.expected);
      return { id, local, title: file.title, tags: file.tags, aliases: file.aliases, expected: file.expected, text: await syllabusText(caseDir) };
    }),
  );
}

export async function loadCases(options: { local: boolean }): Promise<EvalCase[]> {
  return [...(await loadDir(CASES_DIR, false)), ...(options.local ? await loadDir(LOCAL_DIR, true) : [])];
}
