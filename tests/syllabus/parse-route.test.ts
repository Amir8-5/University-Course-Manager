/** The parse route with Clerk and the extractor mocked, and the limit and cache in Postgres (PGlite). */
import { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Extraction } from "@/lib/syllabus/schema";
import { migration, pglite } from "../pglite-neon";

const user = vi.hoisted(() => ({ id: "user_a" }));
vi.mock("@clerk/nextjs/server", () => ({ auth: vi.fn(async () => ({ userId: user.id })) }));
vi.mock("@/lib/syllabus/extract", () => ({ extractGrading: vi.fn() }));
vi.mock("@neondatabase/serverless", async () => (await import("../pglite-neon")).neonOnPGlite());

import { POST } from "@/app/api/syllabus/parse/route";
import { extractGrading } from "@/lib/syllabus/extract";

const extract = vi.mocked(extractGrading);

const extraction: Extraction = {
  components: [{ name: "Final exam", kind: "test", weight: 100, count: 1, dropLowest: 0, weightsByRank: null, items: [] }],
  finalExam: null,
  alternativeWeightings: [],
  notes: [],
};
const reply = (truncated = false) => ({
  extraction,
  model: "m",
  truncated,
  repaired: false,
  usage: { promptTokens: 1, completionTokens: 1 },
});

function parse(text: string) {
  const form = new FormData();
  form.append("text", text);
  return POST(new Request("http://localhost/api/syllabus/parse", { method: "POST", body: form }));
}

beforeEach(async () => {
  process.env.GROQ_API_KEY = "test-key";
  extract.mockReset();
  pglite.db = new PGlite();
  for (const file of ["000_initial.sql", "001_grading.sql", "002_syllabus_parses.sql"]) {
    await pglite.db.exec(migration(file));
  }
});

describe("POST /api/syllabus/parse", () => {
  it("returns what v2 read, and serves repeats from the cache without using up a parse", async () => {
    user.id = "user_cache";
    extract.mockResolvedValue(reply());

    for (let i = 0; i < 3; i++) {
      const res = await parse("Final exam 100%");
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ extraction, truncated: false });
    }
    expect(extract).toHaveBeenCalledTimes(1);

    // Another student uploading the same syllabus doesn't call the model either.
    user.id = "user_classmate";
    expect((await parse("Final exam 100%")).status).toBe(200);
    expect(extract).toHaveBeenCalledTimes(1);

    // The cached repeats were free, so one more new syllabus fits in the daily two.
    user.id = "user_cache";
    expect((await parse("Final exam 100%, now in bold")).status).toBe(200);
    const res = await parse("A third syllabus");
    expect(res.status).toBe(429);
    expect((await res.json()).error).toMatch(/ones already parsed are free/);

    // Out of parses, a syllabus already parsed still comes from the cache.
    expect((await parse("Final exam 100%")).status).toBe(200);
    expect(extract).toHaveBeenCalledTimes(2);
  });

  it("gives back the parse when extraction fails", async () => {
    user.id = "user_fail";
    extract.mockRejectedValue(new Error("Groq is down"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await parse("Midterm 40%, final 60%");
    expect(res.status).toBe(502);
    expect(extract).toHaveBeenCalledTimes(2); // retried once

    extract.mockResolvedValue(reply(true));
    expect((await parse("Midterm 40%, final 60%")).status).toBe(200);
    expect((await parse("Another one")).status).toBe(200);
  });

  it("answers 503, without calling the model, when the limit can't be checked", async () => {
    user.id = "user_no_db";
    pglite.db = new PGlite(); // no migrations: the tables don't exist
    vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await parse("Final exam 100%");
    expect(res.status).toBe(503);
    expect(extract).not.toHaveBeenCalled();
  });
});
