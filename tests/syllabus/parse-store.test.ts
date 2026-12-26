/** The daily parse limit and the parse cache, run against Postgres (PGlite) with the real migrations. */
import { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Extraction } from "@/lib/syllabus/schema";
import { migration, pglite } from "../pglite-neon";

vi.mock("@neondatabase/serverless", async () => (await import("../pglite-neon")).neonOnPGlite());

import {
  DAILY_PARSES,
  cachedParse,
  giveBackParse,
  parseCacheKey,
  saveParse,
  takeParse,
} from "@/lib/syllabus/parse-store";

const extraction: Extraction = {
  components: [{ name: "Final exam", kind: "test", weight: 100, count: 1, dropLowest: 0, weightsByRank: null, items: [] }],
  finalExam: null,
  alternativeWeightings: [],
  notes: [],
};

beforeEach(async () => {
  pglite.db = new PGlite();
  for (const file of ["000_initial.sql", "001_grading.sql", "002_syllabus_parses.sql"]) {
    await pglite.db.exec(migration(file));
  }
});

describe("daily parse limit", () => {
  it(`allows ${DAILY_PARSES} parses a day, and a failed parse doesn't count`, async () => {
    const first = await takeParse("user_a");
    const second = await takeParse("user_a");
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(await takeParse("user_a")).toBeNull();

    await giveBackParse(second!);
    expect(await takeParse("user_a")).not.toBeNull();
    expect(await takeParse("user_a")).toBeNull();
  });

  it("counts each user separately and forgets parses older than a day", async () => {
    await pglite.db!.query(
      `INSERT INTO syllabus_parses (user_id, created_at) VALUES ('user_a', now() - interval '25 hours'), ('user_a', now() - interval '30 hours')`,
    );

    expect(await takeParse("user_a")).not.toBeNull();
    expect(await takeParse("user_b")).not.toBeNull();
    expect(await takeParse("user_a")).not.toBeNull();
    expect(await takeParse("user_a")).toBeNull();

    // Taking a parse cleared the old rows.
    const { rows } = await pglite.db!.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM syllabus_parses WHERE user_id = 'user_a'`,
    );
    expect(rows[0].n).toBe(2);
  });
});

describe("parse cache", () => {
  it("serves a saved parse, counts the hits and keeps the first answer", async () => {
    const key = parseCacheKey("2.1", "openai/gpt-oss-120b", "Final exam 100%");
    expect(await cachedParse(key)).toBeNull();

    await saveParse(key, { extraction, truncated: false });
    await saveParse(key, { extraction: { ...extraction, notes: ["a later answer"] }, truncated: true });

    expect(await cachedParse(key)).toEqual({ extraction, truncated: false });
    expect(await cachedParse(key)).toEqual({ extraction, truncated: false });
    const { rows } = await pglite.db!.query<{ hits: number }>(`SELECT hits FROM syllabus_parse_cache WHERE key = $1`, [key]);
    expect(rows[0].hits).toBe(2);
  });

  it("reads a syllabus again for a new prompt or model", () => {
    const key = parseCacheKey("2.1", "openai/gpt-oss-120b", "Final exam 100%");
    expect(parseCacheKey("2.2", "openai/gpt-oss-120b", "Final exam 100%")).not.toBe(key);
    expect(parseCacheKey("2.1", "openai/gpt-oss-20b", "Final exam 100%")).not.toBe(key);
    expect(parseCacheKey("2.1", "openai/gpt-oss-120b", "Final exam 100%")).toBe(key);
  });

  it("treats a cached parse that no longer fits the schema as a miss", async () => {
    await pglite.db!.query(
      `INSERT INTO syllabus_parse_cache (key, extraction, truncated) VALUES ('old', '{"items": []}'::jsonb, false)`,
    );
    expect(await cachedParse("old")).toBeNull();

    // The old row is gone, so the new answer can be saved under the same key.
    await saveParse("old", { extraction, truncated: false });
    expect(await cachedParse("old")).toEqual({ extraction, truncated: false });
  });

  it("can run the migration again", async () => {
    await saveParse("k", { extraction, truncated: false });
    await pglite.db!.exec(migration("002_syllabus_parses.sql"));
    expect(await cachedParse("k")).not.toBeNull();
  });
});
