import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Extraction } from "@/lib/syllabus/schema";

const user = vi.hoisted(() => ({ id: "user_a" }));
vi.mock("@clerk/nextjs/server", () => ({ auth: vi.fn(async () => ({ userId: user.id })) }));
vi.mock("@/lib/syllabus/extract", () => ({ extractGrading: vi.fn() }));

import { POST } from "@/app/api/syllabus/parse/route";
import { extractGrading } from "@/lib/syllabus/extract";

const extract = vi.mocked(extractGrading);

const extraction: Extraction = {
  components: [{ name: "Final exam", kind: "test", weight: 100, count: 1, dropLowest: 0, weightsByRank: null, items: [] }],
  finalExam: null,
  alternativeWeightings: [],
  notes: [],
};

function parse(text: string) {
  const form = new FormData();
  form.append("text", text);
  return POST(new Request("http://localhost/api/syllabus/parse", { method: "POST", body: form }));
}

beforeEach(() => {
  process.env.GROQ_API_KEY = "test-key";
  extract.mockReset();
});

describe("POST /api/syllabus/parse", () => {
  it("returns what v2 read, and answers repeats from the cache without using up a parse", async () => {
    user.id = "user_cache";
    extract.mockResolvedValue({ extraction, model: "m", truncated: false, repaired: false, usage: { promptTokens: 1, completionTokens: 1 } });

    for (let i = 0; i < 3; i++) {
      const res = await parse("Final exam 100%");
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ extraction, truncated: false });
    }
    expect(extract).toHaveBeenCalledTimes(1);

    // The cached repeats were free, so one more new syllabus fits in the daily two.
    expect((await parse("Final exam 100%, now in bold")).status).toBe(200);
    expect((await parse("A third syllabus")).status).toBe(429);
  });

  it("gives back the parse when extraction fails", async () => {
    user.id = "user_fail";
    extract.mockRejectedValue(new Error("Groq is down"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await parse("Midterm 40%, final 60%");
    expect(res.status).toBe(502);
    expect(extract).toHaveBeenCalledTimes(2); // retried once

    extract.mockResolvedValue({ extraction, model: "m", truncated: true, repaired: false, usage: { promptTokens: 1, completionTokens: 1 } });
    expect((await parse("Midterm 40%, final 60%")).status).toBe(200);
    expect((await parse("Another one")).status).toBe(200);
  });
});
