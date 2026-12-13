/**
 * The daily syllabus-parse limit and the shared parse cache, in Postgres
 * (migration 002). Server-only: the route imports it, the browser never does.
 */
import { createHash } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import type { SyllabusParseResponse } from "../syllabus-api";
import { ExtractionSchema } from "./schema";

/** Parses that call the model, per user, in any 24 hours. Cache hits are free. */
export const DAILY_PARSES = 2;

const sql = neon(process.env.UNIVERSITY_DATABASE_URL || process.env.DATABASE_URL!, {
  fetchOptions: { cache: "no-store" },
});

/** Whether the user has a parse left. Only a hint for failing fast: `takeParse` decides. */
export async function hasParseLeft(userId: string): Promise<boolean> {
  const [row] = await sql`
    SELECT count(*)::int AS used FROM syllabus_parses
    WHERE user_id = ${userId} AND created_at > now() - interval '1 day'`;
  return (row.used as number) < DAILY_PARSES;
}

/**
 * Takes one of the user's parses, or returns null if they've used them all.
 *
 * The per-user advisory lock makes the count and the insert one step, so two
 * requests at once can't both take the last parse. Rows older than a day are
 * deleted on the way, which keeps the table to a few rows per user.
 */
export async function takeParse(userId: string): Promise<number | null> {
  const [, , inserted] = await sql.transaction([
    sql`SELECT pg_advisory_xact_lock(hashtext(${userId}))`,
    sql`DELETE FROM syllabus_parses WHERE user_id = ${userId} AND created_at <= now() - interval '1 day'`,
    sql`
      INSERT INTO syllabus_parses (user_id)
      SELECT ${userId}
      WHERE (SELECT count(*) FROM syllabus_parses WHERE user_id = ${userId}) < ${DAILY_PARSES}
      RETURNING id`,
  ]);
  return inserted.length > 0 ? Number(inserted[0].id) : null;
}

/** Gives back a parse whose extraction failed. */
export async function giveBackParse(id: number): Promise<void> {
  await sql`DELETE FROM syllabus_parses WHERE id = ${id}`;
}

/** Cache key: a new prompt or model reads the syllabus again. */
export function parseCacheKey(promptVersion: string, model: string, text: string): string {
  return createHash("sha256").update(`${promptVersion}\n${model}\n${text}`).digest("hex");
}

/** A cached parse, counted as a hit, or null. Entries that no longer match the schema are misses. */
export async function cachedParse(key: string): Promise<SyllabusParseResponse | null> {
  const [row] = await sql`
    UPDATE syllabus_parse_cache SET hits = hits + 1 WHERE key = ${key}
    RETURNING extraction, truncated`;
  if (!row) return null;
  const extraction = ExtractionSchema.safeParse(row.extraction);
  return extraction.success ? { extraction: extraction.data, truncated: row.truncated as boolean } : null;
}

export async function saveParse(key: string, parse: SyllabusParseResponse): Promise<void> {
  await sql`
    INSERT INTO syllabus_parse_cache (key, extraction, truncated)
    VALUES (${key}, ${JSON.stringify(parse.extraction)}::jsonb, ${parse.truncated})
    ON CONFLICT (key) DO NOTHING`;
}
