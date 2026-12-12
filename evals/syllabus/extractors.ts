import Groq from "groq-sdk";
import { extractCourseworkWithGroq, getGroqModel } from "@/lib/groq-syllabus";
import { extractGrading } from "@/lib/syllabus/extract";
import { PROMPT_VERSION } from "@/lib/syllabus/prompt";
import type { Extraction } from "@/lib/syllabus/schema";

export type ExtractorRun = { extraction: Extraction; tokens: number | null };

export type Extractor = {
  id: string;
  /** Part of the cache key: change it and cached answers are ignored. */
  version: string;
  run: (text: string, model: string) => Promise<ExtractorRun>;
};

/** v1, the extractor in the app today: a flat list of items, each with its own weight. */
const v1: Extractor = {
  id: "v1",
  version: "1",
  run: async (text, model) => {
    if (model !== getGroqModel()) throw new Error("v1 always uses GROQ_MODEL");
    const rows = await extractCourseworkWithGroq(text);
    return {
      tokens: null,
      extraction: {
        components: rows.map((r) => ({
          name: r.name,
          kind: r.kind,
          weight: r.weightPercent,
          count: 1,
          dropLowest: 0,
          weightsByRank: null,
          items: [],
        })),
        finalExam: null,
        alternativeWeightings: [],
        notes: [],
      },
    };
  },
};

/** v2: the grading scheme with categories, drops, weights by rank and rules. */
const v2: Extractor = {
  id: "v2",
  version: PROMPT_VERSION,
  run: async (text, model) => {
    // The runner retries rate limits itself, with the wait Groq asks for.
    const client = new Groq({ apiKey: process.env.GROQ_API_KEY, maxRetries: 0 });
    const r = await extractGrading(text, { model, client });
    return { extraction: r.extraction, tokens: r.usage.promptTokens + r.usage.completionTokens };
  },
};

export const EXTRACTORS: Record<string, Extractor> = { v1, v2 };
