import Groq from "groq-sdk";
import { z } from "zod";
import { getGroqModel } from "../groq-syllabus";
import { SYLLABUS_SYSTEM_PROMPT } from "./prompt";
import { ExtractionSchema, extractionJsonSchema, type Extraction } from "./schema";
import { selectRelevantText } from "./select-text";

/** Groq models with strict structured outputs; others get JSON mode and the schema in the prompt. */
const STRICT_MODELS = new Set(["openai/gpt-oss-20b", "openai/gpt-oss-120b"]);

/** Syllabus characters sent to the model, about 4k tokens. */
export const MAX_SYLLABUS_CHARS = 16_000;

type Message = Groq.Chat.Completions.ChatCompletionMessageParam;

export type ExtractOptions = {
  model?: string;
  reasoningEffort?: "low" | "medium" | "high";
  maxChars?: number;
  /** For tests and the eval harness; defaults to a client using GROQ_API_KEY. */
  client?: Pick<Groq, "chat">;
};

export type ExtractResult = {
  extraction: Extraction;
  model: string;
  /** The syllabus was longer than `maxChars`, so only its grading parts were sent. */
  truncated: boolean;
  /** The first answer didn't match the schema and the model corrected it. */
  repaired: boolean;
  usage: { promptTokens: number; completionTokens: number };
};

function parse(content: string): { ok: true; data: Extraction } | { ok: false; error: string } {
  let json: unknown;
  try {
    json = JSON.parse(content);
  } catch {
    return { ok: false, error: "The answer wasn't valid JSON." };
  }
  const result = ExtractionSchema.safeParse(json);
  return result.success ? { ok: true, data: result.data } : { ok: false, error: z.prettifyError(result.error).slice(0, 2000) };
}

/**
 * Reads a course's grading scheme from syllabus text with a Groq model.
 *
 * Long syllabi are cut down to their grading parts first. The answer is
 * validated against the schema; if it doesn't match, the model gets the
 * errors and one chance to fix them.
 */
export async function extractGrading(syllabus: string, options: ExtractOptions = {}): Promise<ExtractResult> {
  const model = options.model ?? getGroqModel();
  let client = options.client;
  if (!client) {
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) throw new Error("GROQ_API_KEY is not configured");
    client = new Groq({ apiKey });
  }

  const { text, truncated } = selectRelevantText(syllabus, options.maxChars ?? MAX_SYLLABUS_CHARS);
  const strict = STRICT_MODELS.has(model);
  const messages: Message[] = [
    {
      role: "system",
      content: strict
        ? SYLLABUS_SYSTEM_PROMPT
        : `${SYLLABUS_SYSTEM_PROMPT}\n\nJSON Schema:\n${JSON.stringify(extractionJsonSchema())}`,
    },
    { role: "user", content: `Syllabus${truncated ? " (the parts about grading)" : ""}:\n\n${text}` },
  ];
  const usage = { promptTokens: 0, completionTokens: 0 };

  const ask = async (): Promise<string> => {
    const completion = await client.chat.completions.create({
      model,
      messages,
      temperature: 0,
      response_format: strict
        ? { type: "json_schema", json_schema: { name: "syllabus_grading", schema: extractionJsonSchema(), strict: true } }
        : { type: "json_object" },
      ...(options.reasoningEffort ? { reasoning_effort: options.reasoningEffort } : {}),
    });
    usage.promptTokens += completion.usage?.prompt_tokens ?? 0;
    usage.completionTokens += completion.usage?.completion_tokens ?? 0;
    return completion.choices[0]?.message?.content ?? "";
  };

  const first = await ask();
  let result = parse(first);
  let repaired = false;
  if (!result.ok) {
    messages.push(
      { role: "assistant", content: first },
      { role: "user", content: `That doesn't match the schema:\n${result.error}\nReply with the corrected JSON only.` },
    );
    result = parse(await ask());
    repaired = true;
    if (!result.ok) throw new Error(`The model's answer didn't match the schema: ${result.error}`);
  }
  return { extraction: result.data, model, truncated, repaired, usage };
}
