/**
 * A stand-in for Neon's `sql` tag and `sql.transaction`, executed by an
 * in-memory Postgres (PGlite), so tests check real SQL without a Neon
 * connection. Use it from a test file with:
 *
 *   vi.mock("@neondatabase/serverless", async () => (await import("./pglite-neon")).neonOnPGlite());
 *
 * and set `pglite.db` to a fresh database before each test.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";

export const pglite: { db: PGlite | null } = { db: null };

export const migration = (name: string) => readFileSync(join(__dirname, "..", "db", "migrations", name), "utf8");

type Query = PromiseLike<Record<string, unknown>[]> & { run: () => Promise<Record<string, unknown>[]> };

export function neonOnPGlite() {
  const tag = (strings: TemplateStringsArray, ...values: unknown[]): Query => {
    const text = strings.slice(1).reduce((acc, s, i) => `${acc}$${i + 1}${s}`, strings[0]);
    const run = async () => (await pglite.db!.query<Record<string, unknown>>(text, values)).rows;
    return { run, then: (onOk, onErr) => run().then(onOk, onErr) };
  };
  const transaction = async (queries: Query[]) => {
    const db = pglite.db!;
    await db.exec("BEGIN");
    try {
      const results = [];
      for (const q of queries) results.push(await q.run());
      await db.exec("COMMIT");
      return results;
    } catch (err) {
      await db.exec("ROLLBACK");
      throw err;
    }
  };
  return { neon: () => Object.assign(tag, { transaction }) };
}
