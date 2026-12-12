/**
 * Syllabus extraction evals: runs each extractor on each case and scores it.
 *
 *   npm run eval:syllabus -- [--extractor v2] [--case phl] [--repeat 3] [--local] [--no-cache] [--verbose]
 *
 * Answers are cached in .cache/ by extractor version, model and syllabus, so
 * a rerun only calls the model for what changed. Results go to results/.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { getGroqModel } from "@/lib/groq-syllabus";
import { loadCases, type EvalCase } from "./cases";
import { EXTRACTORS, type Extractor, type ExtractorRun } from "./extractors";
import { GRADE_TOLERANCE, scoreExtraction, type CaseScore } from "./score";

const CACHE_DIR = path.join(__dirname, ".cache");
const RESULTS_DIR = path.join(__dirname, "results");

type Args = { extractors: string[]; cases: string[]; repeat: number; local: boolean; cache: boolean; verbose: boolean; model: string };

function parseArgs(argv: string[]): Args {
  const args: Args = { extractors: [], cases: [], repeat: 1, local: false, cache: true, verbose: false, model: getGroqModel() };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--extractor") args.extractors.push(argv[++i]);
    else if (a === "--case") args.cases.push(argv[++i]);
    else if (a === "--repeat") args.repeat = Math.max(1, Number(argv[++i]) || 1);
    else if (a === "--model") args.model = argv[++i];
    else if (a === "--local") args.local = true;
    else if (a === "--no-cache") args.cache = false;
    else if (a === "--verbose") args.verbose = true;
    else throw new Error(`Unknown option ${a}`);
  }
  if (args.extractors.length === 0) args.extractors = Object.keys(EXTRACTORS);
  for (const id of args.extractors) if (!EXTRACTORS[id]) throw new Error(`Unknown extractor ${id}`);
  return args;
}

type Run = {
  case: string;
  extractor: string;
  model: string;
  repeat: number;
  cached: boolean;
  ms: number | null;
  tokens: number | null;
  score: CaseScore | null;
  error: string | null;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Calls the extractor, waiting out rate limits (Groq's free tier allows a few calls a minute). */
async function withRateLimit(fn: () => Promise<ExtractorRun>): Promise<ExtractorRun> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      const err = e as { status?: number; headers?: Record<string, string> | Headers };
      if (err.status !== 429 || attempt >= 6) throw e;
      const header = err.headers instanceof Headers ? err.headers.get("retry-after") : err.headers?.["retry-after"];
      const wait = Math.min(120, Number(header) || 15 * (attempt + 1));
      console.log(`  rate limited, waiting ${wait}s`);
      await sleep(wait * 1000);
    }
  }
}

async function extract(extractor: Extractor, c: EvalCase, repeat: number, args: Args) {
  const key = createHash("sha256")
    .update(JSON.stringify({ extractor: extractor.id, version: extractor.version, model: args.model, text: c.text, repeat }))
    .digest("hex")
    .slice(0, 24);
  const file = path.join(CACHE_DIR, `${key}.json`);
  if (args.cache) {
    try {
      return { ...(JSON.parse(await readFile(file, "utf8")) as ExtractorRun & { ms: number }), cached: true };
    } catch {
      // not cached yet
    }
  }
  const start = Date.now();
  const result = await withRateLimit(() => extractor.run(c.text, args.model));
  const run = { ...result, ms: Date.now() - start };
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(file, JSON.stringify(run, null, 2));
  return { ...run, cached: false };
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : NaN);
const share = (xs: (boolean | null)[]) => {
  const known = xs.filter((x): x is boolean => x !== null);
  return known.length ? `${pct(known.filter(Boolean).length / known.length)} (${known.length})` : "–";
};

function summarize(runs: Run[], args: Args): string {
  const lines = [
    `Model: ${args.model}. A case passes when the course grade comes out within ${GRADE_TOLERANCE} points of the syllabus.`,
    "",
    "| Extractor | Cases passed | Mean grade error | Component F1 | Weights right | Counts and drops right | Final-exam rule | Alt. weightings | Errors |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const id of args.extractors) {
    const mine = runs.filter((r) => r.extractor === id);
    const scored = mine.map((r) => r.score).filter((s): s is CaseScore => s !== null);
    lines.push(
      `| ${id} | ${scored.filter((s) => s.pass).length}/${mine.length} | ${mean(scored.map((s) => s.gradeError)).toFixed(2)} | ` +
        `${mean(scored.map((s) => s.components.f1)).toFixed(2)} | ${pct(mean(scored.map((s) => s.weights)))} | ` +
        `${pct(mean(scored.map((s) => s.structure)))} | ${share(scored.map((s) => s.finalRule))} | ` +
        `${share(scored.map((s) => s.schemes))} | ${mine.filter((r) => r.error).length} |`,
    );
  }
  lines.push("", "| Case | " + args.extractors.map((id) => `${id} grade error`).join(" | ") + " |", "| --- |" + " --- |".repeat(args.extractors.length));
  for (const c of [...new Set(runs.map((r) => r.case))]) {
    const cell = (id: string) =>
      runs
        .filter((r) => r.case === c && r.extractor === id)
        .map((r) => (r.score ? `${r.score.pass ? "✓" : "✗"} ${r.score.gradeError.toFixed(2)}` : "error"))
        .join(", ");
    lines.push(`| ${c} | ${args.extractors.map(cell).join(" | ")} |`);
  }
  return lines.join("\n");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cases = (await loadCases({ local: args.local })).filter((c) => !args.cases.length || args.cases.some((q) => c.id.includes(q)));
  if (cases.length === 0) throw new Error("No cases match");
  if (!process.env.GROQ_API_KEY) console.warn("GROQ_API_KEY isn't set: only cached answers will work.");

  const runs: Run[] = [];
  for (const id of args.extractors) {
    for (const c of cases) {
      for (let repeat = 0; repeat < args.repeat; repeat++) {
        const run: Run = { case: c.id, extractor: id, model: args.model, repeat, cached: false, ms: null, tokens: null, score: null, error: null };
        try {
          const r = await extract(EXTRACTORS[id], c, repeat, args);
          Object.assign(run, { cached: r.cached, ms: r.ms, tokens: r.tokens, score: scoreExtraction(c.expected, c.aliases, r.extraction) });
        } catch (e) {
          run.error = e instanceof Error ? e.message : String(e);
        }
        runs.push(run);
        const s = run.score;
        console.log(
          `${id} ${c.id}${args.repeat > 1 ? ` #${repeat + 1}` : ""}: ` +
            (s ? `${s.pass ? "pass" : "FAIL"}, grade error ${s.gradeError}${run.cached ? " (cached)" : ` (${run.ms} ms)`}` : `error: ${run.error}`),
        );
        if (s && (args.verbose || !s.pass)) for (const p of s.problems) console.log(`    ${p}`);
      }
    }
  }

  const summary = summarize(runs, args);
  console.log(`\n${summary}`);
  await mkdir(RESULTS_DIR, { recursive: true });
  await writeFile(path.join(RESULTS_DIR, "latest.json"), JSON.stringify({ args, runs }, null, 2));
  await writeFile(path.join(RESULTS_DIR, "latest.md"), `${summary}\n`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
