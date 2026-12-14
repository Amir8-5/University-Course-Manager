/** Moving a guest's courses into an account, with the real SQL on PGlite. */
import { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Course } from "@/lib/types";
import { makeCourse, makeItem } from "./fixtures";
import { migration, pglite } from "./pglite-neon";

const { authMock } = vi.hoisted(() => ({ authMock: vi.fn() }));
vi.mock("@clerk/nextjs/server", () => ({ auth: () => authMock() }));
vi.mock("@neondatabase/serverless", async () => (await import("./pglite-neon")).neonOnPGlite());
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { moveGuestCoursesAction } from "@/app/actions/guest";
import { fetchCoursesAction, fetchGpaScaleAction, saveGpaScaleAction } from "@/app/actions/db";
import { withFreshIds } from "@/lib/course-ids";
import { defaultsForScale } from "@/lib/gpa-store";
import { CourseSchema } from "@/lib/validation";

/** A guest course with a category, a standalone final, a scheme and the final rule. */
function guestCourse(title: string): Course {
  const labs = crypto.randomUUID();
  const final = makeItem({ kind: "test", name: "Final", score: null, weight: 60 });
  return makeCourse({
    title,
    code: `${title}H1`,
    grading: {
      categories: [{ id: labs, name: "Labs", weight: 40, dropLowest: 1 }],
      schemes: [{ id: crypto.randomUUID(), name: "Final-heavy", weights: { [labs]: 20, [final.id]: 80 } }],
      finalCategoryId: final.id,
      finalExamRule: { minPercent: 40, capPercent: 47 },
      bonusPoints: 0,
    },
    items: [makeItem({ name: "Lab 1", score: 90, categoryId: labs }), makeItem({ name: "Lab 2", score: 70, categoryId: labs }), final],
  });
}

const scale9 = { scaleType: "9.0" as const, grades: defaultsForScale("9.0") };

beforeEach(async () => {
  pglite.db = new PGlite();
  await pglite.db.exec(migration("000_initial.sql"));
  await pglite.db.exec(migration("001_grading.sql"));
  authMock.mockResolvedValue({ userId: "user_1" });
});

describe("withFreshIds", () => {
  it("replaces every id and keeps every reference pointing at the right thing", () => {
    const course = guestCourse("CSC311");
    let n = 0;
    const copy = withFreshIds(course, () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`);

    const before = [course.id, ...course.items.map((i) => i.id), ...course.grading.categories.map((c) => c.id)];
    const after = [copy.id, ...copy.items.map((i) => i.id), ...copy.grading.categories.map((c) => c.id)];
    expect(after.some((id) => before.includes(id))).toBe(false);

    const labs = copy.grading.categories[0].id;
    const final = copy.items[2].id;
    expect(copy.items.slice(0, 2).map((i) => i.categoryId)).toEqual([labs, labs]);
    expect(copy.grading.finalCategoryId).toBe(final);
    expect(copy.grading.schemes[0].weights).toEqual({ [labs]: 20, [final]: 80 });
    expect(CourseSchema.safeParse(copy).success).toBe(true);
  });
});

describe("moveGuestCoursesAction", () => {
  it("adds the guest's courses next to the account's, with the same grading under new ids", async () => {
    const guest = [guestCourse("CSC311"), guestCourse("CSC369")];
    const { moved } = await moveGuestCoursesAction(guest, scale9);
    expect(moved).toBe(2);

    const saved = await fetchCoursesAction();
    expect(saved.map((c) => c.title).sort()).toEqual(["CSC311", "CSC369"]);
    for (const course of saved) {
      expect(guest.some((g) => g.id === course.id)).toBe(false);
      expect(CourseSchema.safeParse(course).success).toBe(true);
      expect(course.items.map((i) => [i.name, i.score])).toEqual([
        ["Lab 1", 90],
        ["Lab 2", 70],
        ["Final", null],
      ]);
      expect(course.grading.finalExamRule).toEqual({ minPercent: 40, capPercent: 47 });
    }
    expect((await fetchGpaScaleAction())?.scaleType).toBe("9.0");
  });

  it("overwrites instead of duplicating when the same courses are moved again", async () => {
    const guest = [guestCourse("CSC311")];
    await moveGuestCoursesAction(guest, null);
    await moveGuestCoursesAction([{ ...guest[0], title: "CSC311 (edited)" }], null);

    expect((await fetchCoursesAction()).map((c) => c.title)).toEqual(["CSC311 (edited)"]);
  });

  it("gives two accounts different ids for the same guest courses", async () => {
    const guest = [guestCourse("CSC311")];
    await moveGuestCoursesAction(guest, null);
    authMock.mockResolvedValue({ userId: "user_2" });
    await moveGuestCoursesAction(guest, null);

    const [mine] = await fetchCoursesAction();
    authMock.mockResolvedValue({ userId: "user_1" });
    const [theirs] = await fetchCoursesAction();
    expect(mine.id).not.toBe(theirs.id);
  });

  it("keeps the account's own GPA scale", async () => {
    await saveGpaScaleAction("4.0", defaultsForScale("4.0"));
    await moveGuestCoursesAction([guestCourse("CSC311")], scale9);
    expect((await fetchGpaScaleAction())?.scaleType).toBe("4.0");
  });

  it("refuses a visitor and invalid courses", async () => {
    await expect(moveGuestCoursesAction([guestCourse("CSC311")], null)).resolves.toEqual({ moved: 1 });
    await expect(moveGuestCoursesAction([{ ...guestCourse("Bad"), creditHours: -1 }], null)).rejects.toThrow();
    authMock.mockResolvedValue({ userId: null });
    await expect(moveGuestCoursesAction([guestCourse("CSC311")], null)).rejects.toThrow("Unauthorized");
  });
});
