import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { migration, pglite } from "./pglite-neon";

vi.mock("@neondatabase/serverless", async () => (await import("./pglite-neon")).neonOnPGlite());

import {
  getPublishedByPrefix,
  getPublishedEntry,
  getUserSchemeStates,
  listMyPublishedForCourse,
  listSitemapEntries,
  publishScheme,
  rateScheme,
  recordSchemeCopy,
  reportScheme,
  searchLibrary,
  withdrawScheme,
} from "../lib/library/store";
import { courseToSharedScheme } from "../lib/library/types";

const CAT_ID = "11111111-1111-4111-8111-111111111111";
const ITEM_ID = "22222222-2222-4222-8222-222222222222";
const COURSE_ID = "33333333-3333-4333-8333-333333333333";

function makeBaseInput(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    university: "uoft",
    courseCode: "csc 384h1",
    term: "2026-fall",
    title: "Introduction to Artificial Intelligence",
    creditHours: 0.5,
    note: "Official syllabus",
    sourceCourseId: COURSE_ID,
    scheme: {
      categories: [{ id: CAT_ID, name: "Assignments", weight: 40 }],
      items: [
        {
          id: ITEM_ID,
          kind: "assignment",
          name: "A1",
          score: null,
          weight: 0,
          categoryId: CAT_ID,
          possible: 100,
          dueDate: "2026-10-01",
          workStatus: "todo",
        },
      ],
      schemes: [],
      finalCategoryId: null,
      finalExamRule: null,
      warnings: [],
      notes: [],
    },
    ...overrides,
  };
}

describe("scheme library store (PGlite)", () => {
  beforeEach(async () => {
    const db = new PGlite({ extensions: { pg_trgm } });
    await db.exec(migration("006_scheme_library.sql"));
    pglite.db = db;
  });

  it("strips personal scores, bonus points and work status in courseToSharedScheme", () => {
    const shared = courseToSharedScheme({
      grading: {
        categories: [{ id: CAT_ID, name: "Labs", weight: 20 }],
        schemes: [],
        finalCategoryId: null,
        finalExamRule: null,
        bonusPoints: 5,
      },
      items: [
        {
          id: ITEM_ID,
          kind: "assignment",
          name: "Lab 1",
          score: 95,
          weight: 0,
          categoryId: CAT_ID,
          possible: 100,
          dueDate: "2026-09-20",
          workStatus: "graded",
        },
      ],
    });
    expect(shared.items[0].score).toBeNull();
    expect(shared.items[0].workStatus).toBe("todo");
    expect("bonusPoints" in shared).toBe(false);
  });

  it("publishes, updates on same publisher/code/term, never leaks publisher_id or scheme in search", async () => {
    const first = await publishScheme("user_a", makeBaseInput());
    expect(first.updated).toBe(false);

    const second = await publishScheme("user_a", makeBaseInput({ note: "Updated note" }));
    expect(second.updated).toBe(true);
    expect(second.id).toBe(first.id);

    const search = await searchLibrary({ university: "uoft", query: "CSC384", currentTerm: "2026-fall" });
    expect(search.entries).toHaveLength(1);
    const entry = search.entries[0] as Record<string, unknown>;
    expect(entry.courseCode).toBe("CSC384H1");
    expect(entry.codePrefix).toBe("CSC384");
    expect(entry.note).toBe("Updated note");
    expect(entry.categoryCount).toBe(1);
    expect(entry.itemCount).toBe(1);
    expect("publisher_id" in entry).toBe(false);
    expect("publisherId" in entry).toBe(false);
    expect("scheme" in entry).toBe(false);

    const detail = await getPublishedEntry(first.id);
    expect(detail).not.toBeNull();
    expect(detail!.scheme.items[0].score).toBeNull();
    expect("publisher_id" in (detail as Record<string, unknown>)).toBe(false);

    const mine = await listMyPublishedForCourse("user_a", COURSE_ID);
    expect(mine).toHaveLength(1);
    expect(await listMyPublishedForCourse("user_b", COURSE_ID)).toHaveLength(0);
  });

  it("ranks exact code above same prefix, and filters by university", async () => {
    const utm = await publishScheme("u1", makeBaseInput({ courseCode: "CSC384H5", title: "AI UTM" }));
    const stg = await publishScheme("u2", makeBaseInput({ courseCode: "CSC384H1", title: "AI St George" }));
    await publishScheme("u3", makeBaseInput({ courseCode: "CSC385H1", title: "Microprocessors" }));
    await publishScheme("u4", makeBaseInput({ university: "uwaterloo", courseCode: "CS384", title: "Waterloo" }));

    const exact = await searchLibrary({ university: "uoft", query: "CSC384H1", currentTerm: "2026-fall" });
    expect(exact.entries.map((e) => e.id)).toEqual([stg.id, utm.id]);

    const nameSearch = await searchLibrary({ university: "uoft", query: "microprocessors", currentTerm: "2026-fall" });
    expect(nameSearch.entries.map((e) => e.courseCode)).toEqual(["CSC385H1"]);

    const byPrefix = await getPublishedByPrefix("uoft", "CSC384H1", "2026-fall");
    expect(byPrefix).toHaveLength(2);
    const sitemap = await listSitemapEntries();
    expect(sitemap.some((s) => s.university === "uoft" && s.codePrefix === "CSC384")).toBe(true);
    expect(sitemap.some((s) => s.university === "uwaterloo" && s.codePrefix === "CS384")).toBe(true);
  });

  it("counts distinct copies, requires copy to rate, hides average under 3 ratings", async () => {
    const pub = await publishScheme("owner", makeBaseInput());

    // Cannot rate before copying
    const early = await rateScheme("u1", { schemeId: pub.id, stars: 5 });
    expect(early.ok).toBe(false);

    // Distinct copy count
    expect(await recordSchemeCopy("u1", pub.id)).toBe(true);
    expect(await recordSchemeCopy("u1", pub.id)).toBe(false);
    expect(await recordSchemeCopy("u2", pub.id)).toBe(true);
    expect(await recordSchemeCopy("u3", pub.id)).toBe(true);

    expect((await rateScheme("u1", { schemeId: pub.id, stars: 5 })).ok).toBe(true);
    expect((await rateScheme("u2", { schemeId: pub.id, stars: 4 })).ok).toBe(true);

    let detail = await getPublishedEntry(pub.id);
    expect(detail!.copies).toBe(3);
    expect(detail!.ratingCount).toBe(2);
    expect(detail!.rating).toBeNull(); // < 3 ratings hidden

    expect((await rateScheme("u3", { schemeId: pub.id, stars: 5 })).ok).toBe(true);
    detail = await getPublishedEntry(pub.id);
    expect(detail!.ratingCount).toBe(3);
    expect(detail!.rating).toBe(4.7);

    const states = await getUserSchemeStates("u1", [pub.id]);
    expect(states[pub.id]).toEqual({ hasCopied: true, myRating: 5, hasReported: false });
  });

  it("auto-hides after 3 distinct reports and lets only the publisher withdraw", async () => {
    const pub = await publishScheme("owner", makeBaseInput());

    const r1 = await reportScheme("r1", { schemeId: pub.id, reason: "Wrong weights" });
    expect(r1?.hidden).toBe(false);
    const r1Again = await reportScheme("r1", { schemeId: pub.id, reason: "Duplicate report" });
    expect(r1Again?.hidden).toBe(false);
    const r2 = await reportScheme("r2", { schemeId: pub.id, reason: "Outdated" });
    expect(r2?.hidden).toBe(false);
    const r3 = await reportScheme("r3", { schemeId: pub.id, reason: "Spam note" });
    expect(r3?.hidden).toBe(true);

    expect(await getPublishedEntry(pub.id)).toBeNull();
    const search = await searchLibrary({ university: "uoft", query: "CSC384", currentTerm: "2026-fall" });
    expect(search.entries).toHaveLength(0);

    // Non-publisher cannot withdraw
    const pub2 = await publishScheme("owner", makeBaseInput({ courseCode: "CSC369H1" }));
    expect(await withdrawScheme("other", pub2.id)).toBeNull();
    expect(await withdrawScheme("owner", pub2.id)).not.toBeNull();
    expect(await getPublishedEntry(pub2.id)).toBeNull();
  });

  it("strips warnings and notes even if supplied directly to publishScheme", async () => {
    const base = makeBaseInput();
    const pub = await publishScheme("user_a", {
      ...base,
      scheme: {
        ...base.scheme,
        warnings: ["Copied warning prose"],
        notes: ["Verbatim syllabus policy text"],
      },
    });
    const detail = await getPublishedEntry(pub.id);
    expect(detail).not.toBeNull();
    expect(detail!.scheme.warnings).toEqual([]);
    expect(detail!.scheme.notes).toEqual([]);
  });
});
