/** Rules that keep the shared library honest, against Postgres (PGlite) with the real migration. */
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { migration, pglite } from "./pglite-neon";

vi.mock("@neondatabase/serverless", async () => (await import("./pglite-neon")).neonOnPGlite());

import { checkLibraryRateLimit } from "@/lib/library/rate-limit";
import {
  getPublishedEntry,
  publishScheme,
  rateScheme,
  recordSchemeCopy,
  reportScheme,
  withdrawScheme,
} from "@/lib/library/store";

const CAT = "11111111-1111-4111-8111-111111111111";
const input = {
  university: "uoft",
  courseCode: "CSC384H1",
  term: "2026-fall",
  title: "Artificial Intelligence",
  creditHours: 0.5,
  note: "",
  sourceCourseId: "33333333-3333-4333-8333-333333333333",
  scheme: {
    categories: [{ id: CAT, name: "Assignments", weight: 100 }],
    items: [],
    schemes: [],
    finalCategoryId: CAT,
    finalExamRule: null,
    warnings: [],
    notes: [],
  },
};

beforeEach(async () => {
  pglite.db = new PGlite({ extensions: { pg_trgm } });
  await pglite.db.exec(migration("006_scheme_library.sql"));
});

async function hiddenByReports() {
  const { id } = await publishScheme("owner", input);
  for (const user of ["r1", "r2", "r3"]) await reportScheme(user, { schemeId: id, reason: "Spam" });
  expect(await getPublishedEntry(id)).toBeNull();
  return id;
}

describe("moderation", () => {
  it("keeps a reported entry hidden when its publisher publishes again", async () => {
    const id = await hiddenByReports();
    expect(await publishScheme("owner", input)).toMatchObject({ id, hidden: true });
    expect(await getPublishedEntry(id)).toBeNull();
  });

  it("keeps it hidden when the publisher withdraws first, then publishes", async () => {
    const id = await hiddenByReports();
    await withdrawScheme("owner", id);
    expect((await publishScheme("owner", input)).hidden).toBe(true);
    expect(await getPublishedEntry(id)).toBeNull();
  });

  it("still lets a publisher withdraw and republish an entry nobody hid", async () => {
    const { id } = await publishScheme("owner", input);
    await withdrawScheme("owner", id);
    expect(await getPublishedEntry(id)).toBeNull();
    expect((await publishScheme("owner", input)).hidden).toBe(false);
    expect(await getPublishedEntry(id)).not.toBeNull();
  });
});

describe("popularity", () => {
  it("doesn't let publishers raise their own copy count or rating", async () => {
    const { id } = await publishScheme("owner", input);
    expect(await recordSchemeCopy("owner", id)).toBe(false);
    expect((await rateScheme("owner", { schemeId: id, stars: 5 })).ok).toBe(false);
    expect(await getPublishedEntry(id)).toMatchObject({ copies: 0, ratingCount: 0 });
  });
});

describe("privacy", () => {
  it("doesn't publish the IDs of the publisher's own course", async () => {
    const { id } = await publishScheme("owner", input);
    const { scheme } = (await getPublishedEntry(id))!;
    expect(scheme.categories[0].id).not.toBe(CAT);
    expect(scheme.finalCategoryId).toBe(scheme.categories[0].id);
  });
});

describe("rate limit", () => {
  it("stops an address after 60 requests a minute, and forgets the oldest addresses when full", () => {
    for (let i = 0; i < 60; i++) expect(checkLibraryRateLimit("1.1.1.1").allowed).toBe(true);
    expect(checkLibraryRateLimit("1.1.1.1").allowed).toBe(false);

    for (let i = 0; i < 5000; i++) checkLibraryRateLimit(`flood-${i}`);
    // Forgotten, which shows the flood didn't just keep adding to the map.
    expect(checkLibraryRateLimit("1.1.1.1").allowed).toBe(true);
  });
});
