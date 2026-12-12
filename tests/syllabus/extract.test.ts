import { describe, expect, it, vi } from "vitest";
import type Groq from "groq-sdk";
import { extractGrading } from "@/lib/syllabus/extract";
import { extractionJsonSchema, type Extraction } from "@/lib/syllabus/schema";
import { selectRelevantText } from "@/lib/syllabus/select-text";

const answer: Extraction = {
  components: [{ name: "Final exam", kind: "test", weight: 100, count: 1, dropLowest: 0, weightsByRank: null, items: [] }],
  finalExam: null,
  alternativeWeightings: [],
  notes: [],
};

/** A Groq client that replies with each of `replies` in turn. */
function fakeClient(...replies: string[]) {
  const create = vi.fn(async () => ({
    choices: [{ message: { content: replies.shift() ?? "" } }],
    usage: { prompt_tokens: 100, completion_tokens: 20 },
  }));
  return { client: { chat: { completions: { create } } } as unknown as Pick<Groq, "chat">, create };
}

describe("extractGrading", () => {
  it("asks gpt-oss for strict structured output", async () => {
    const { client, create } = fakeClient(JSON.stringify(answer));
    const result = await extractGrading("Final exam 100%", { client, model: "openai/gpt-oss-120b" });

    expect(result).toMatchObject({ extraction: answer, repaired: false, truncated: false });
    expect(result.usage).toEqual({ promptTokens: 100, completionTokens: 20 });
    const request = (create.mock.calls[0] as unknown[])[0] as { response_format: { type: string; json_schema: { strict: boolean } } };
    expect(request.response_format.type).toBe("json_schema");
    expect(request.response_format.json_schema.strict).toBe(true);
  });

  it("puts the schema in the prompt for models without structured outputs", async () => {
    const { client, create } = fakeClient(JSON.stringify(answer));
    await extractGrading("Final exam 100%", { client, model: "some/other-model" });

    const request = (create.mock.calls[0] as unknown[])[0] as { response_format: { type: string }; messages: { content: string }[] };
    expect(request.response_format.type).toBe("json_object");
    expect(request.messages[0].content).toContain("JSON Schema:");
  });

  it("gives the model one chance to fix an answer that doesn't match the schema", async () => {
    const { client, create } = fakeClient(JSON.stringify({ components: "none" }), JSON.stringify(answer));
    const result = await extractGrading("Final exam 100%", { client, model: "openai/gpt-oss-120b" });

    expect(result.repaired).toBe(true);
    expect(result.usage.promptTokens).toBe(200);
    const retry = (create.mock.calls[1] as unknown[])[0] as { messages: { role: string; content: string }[] };
    expect(retry.messages.at(-1)!.content).toContain("doesn't match the schema");
  });

  it("gives up after a second bad answer", async () => {
    const { client } = fakeClient("not json", "still not json");
    await expect(extractGrading("x", { client, model: "openai/gpt-oss-120b" })).rejects.toThrow(/didn't match the schema/);
  });
});

describe("extractionJsonSchema", () => {
  it("meets strict mode's rules: every property required, no extra properties", () => {
    const problems: string[] = [];
    const walk = (node: unknown, path: string) => {
      if (!node || typeof node !== "object") return;
      const n = node as Record<string, unknown>;
      if (n.type === "object") {
        const props = Object.keys((n.properties as object) ?? {});
        const required = (n.required as string[]) ?? [];
        if (props.some((p) => !required.includes(p))) problems.push(`${path}: optional properties`);
        if (n.additionalProperties !== false) problems.push(`${path}: additionalProperties`);
      }
      for (const [k, v] of Object.entries(n)) walk(v, `${path}/${k}`);
    };
    walk(extractionJsonSchema(), "#");
    expect(problems).toEqual([]);
    expect(extractionJsonSchema()).not.toHaveProperty("$schema");
  });
});

describe("selectRelevantText", () => {
  const filler = (n: number) =>
    Array.from({ length: n }, (_, i) => `Reading week ${i}: chapters and discussion of the material for this unit.`).join("\n\n");
  const syllabus = [
    "PHL245H1 Modern Symbolic Logic, Fall 2026",
    filler(40),
    "Grading\nFour in-class tests 55% (13.75% each)\n12 weekly quizzes 10%\nFinal exam 35% (minimum 40%)",
    filler(40),
  ].join("\n\n");

  it("leaves short text alone", () => {
    expect(selectRelevantText("Final exam 100%", 1000)).toEqual({ text: "Final exam 100%", truncated: false });
  });

  it("keeps the opening and the grading table from the middle of a long syllabus", () => {
    const { text, truncated } = selectRelevantText(syllabus, 400);

    expect(truncated).toBe(true);
    expect(text.length).toBeLessThanOrEqual(400);
    expect(text.startsWith("PHL245H1 Modern Symbolic Logic, Fall 2026")).toBe(true);
    expect(text).toContain("Four in-class tests 55% (13.75% each)");
    expect(text).toContain("[...]");
    expect(text).not.toContain("Reading week");
  });
});
