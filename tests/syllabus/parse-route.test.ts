/** The parse route with Clerk and the extractor mocked, and the limit and cache in Postgres (PGlite). */
import { gzipSync } from "node:zlib";
import { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Extraction } from "@/lib/syllabus/schema";
import { migration, pglite } from "../pglite-neon";

const user = vi.hoisted(() => ({ id: "user_a" }));
vi.mock("@clerk/nextjs/server", () => ({ auth: vi.fn(async () => ({ userId: user.id })) }));
vi.mock("@/lib/syllabus/extract", () => ({ extractGrading: vi.fn() }));
vi.mock("@/lib/llamaparse", () => ({ parseDocumentToMarkdown: vi.fn() }));
vi.mock("@neondatabase/serverless", async () => (await import("../pglite-neon")).neonOnPGlite());

import { POST } from "@/app/api/syllabus/parse/route";
import { parseDocumentToMarkdown } from "@/lib/llamaparse";
import { extractGrading } from "@/lib/syllabus/extract";

const extract = vi.mocked(extractGrading);
const llamaParse = vi.mocked(parseDocumentToMarkdown);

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

function parseFile(contents: string, name = "syllabus.docx") {
  const form = new FormData();
  form.append("file", new File([contents], name));
  return POST(new Request("http://localhost/api/syllabus/parse", { method: "POST", body: form }));
}

const send = (body: BodyInit, headers: Record<string, string>) =>
  POST(new Request("http://localhost/api/syllabus/parse", { method: "POST", body, headers }));

beforeEach(async () => {
  process.env.GROQ_API_KEY = "test-key";
  process.env.LLAMA_CLOUD_API_KEY = "test-key";
  extract.mockReset();
  llamaParse.mockReset();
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

describe("uploads LlamaParse reads", () => {
  it("doesn't call LlamaParse once the daily parses are used, even for many uploads at once", async () => {
    user.id = "user_burst";
    llamaParse.mockImplementation(async (buf) => new TextDecoder().decode(buf));
    extract.mockResolvedValue(reply());

    const statuses = await Promise.all(
      Array.from({ length: 6 }, (_, i) => parseFile(`syllabus ${i}`).then((r) => r.status)),
    );
    expect(statuses.sort()).toEqual([200, 200, 429, 429, 429, 429]);
    expect(llamaParse).toHaveBeenCalledTimes(2);
  });

  it("serves the same file again without paying to read it", async () => {
    user.id = "user_same_file";
    llamaParse.mockResolvedValue("Final exam 100%");
    extract.mockResolvedValue(reply());

    for (let i = 0; i < 3; i++) expect((await parseFile("same bytes")).status).toBe(200);
    expect(llamaParse).toHaveBeenCalledTimes(1);
    expect(extract).toHaveBeenCalledTimes(1);
  });

  it("gives the parse back when LlamaParse fails", async () => {
    user.id = "user_llama_down";
    vi.spyOn(console, "error").mockImplementation(() => {});
    llamaParse.mockRejectedValue(new Error("down"));
    for (let i = 0; i < 3; i++) expect((await parseFile(`file ${i}`)).status).toBe(502);

    llamaParse.mockResolvedValue("Final exam 100%");
    extract.mockResolvedValue(reply());
    expect((await parseFile("file 9")).status).toBe(200);
  });
});

describe("request limits", () => {
  beforeEach(() => {
    user.id = "user_limits";
  });

  it("stops unpacking a small gzip that expands past the limit", async () => {
    const bomb = gzipSync(Buffer.alloc(40 * 1024 * 1024));
    expect(bomb.length).toBeLessThan(100_000);
    const res = await send(bomb, { "content-type": "multipart/form-data; boundary=x", "content-encoding": "gzip" });
    expect(res.status).toBe(413);
    expect(extract).not.toHaveBeenCalled();
  });

  it("refuses an oversized body and very long pasted text", async () => {
    const big = await send(Buffer.alloc(6 * 1024 * 1024), { "content-type": "multipart/form-data; boundary=x" });
    expect(big.status).toBe(413);
    expect((await parse("a".repeat(500_001))).status).toBe(413);
    expect(extract).not.toHaveBeenCalled();
  });

  it("accepts the admin token only when it matches", async () => {
    user.id = "";
    process.env.ADMIN_TOKEN = "right";
    extract.mockResolvedValue(reply());
    const withToken = (token: string) => {
      const form = new FormData();
      form.append("text", "Final exam 100%");
      return send(form, { "x-admin-token": token });
    };
    expect((await withToken("wrong")).status).toBe(401);
    expect((await withToken("right")).status).toBe(200);
    delete process.env.ADMIN_TOKEN;
  });
});
