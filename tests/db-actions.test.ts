import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Course } from "@/lib/types";

type Query = { text: string; values: unknown[] };

const { authMock, transactionMock, queries, sql } = vi.hoisted(() => {
  const queries: Query[] = [];
  const transactionMock = vi.fn();
  const tag = (strings: TemplateStringsArray, ...values: unknown[]): Query => {
    const q = { text: strings.join("$?"), values };
    queries.push(q);
    return q;
  };
  return {
    authMock: vi.fn(),
    transactionMock,
    queries,
    sql: Object.assign(tag, { transaction: transactionMock }),
  };
});

vi.mock("@clerk/nextjs/server", () => ({ auth: () => authMock() }));
vi.mock("@neondatabase/serverless", () => ({ neon: () => sql }));

import { deleteCourseAction, saveCourseAction } from "@/app/actions/db";

function course(overrides: Partial<Course> = {}): Course {
  return {
    id: crypto.randomUUID(),
    title: "CSC369",
    code: "CSC369H1",
    creditHours: 0.5,
    status: "in_progress",
    finalPercent: null,
    items: [
      { id: crypto.randomUUID(), kind: "test", name: "Midterm 1", score: 65.8, weight: 15 },
      { id: crypto.randomUUID(), kind: "test", name: "Final", score: null, weight: 35 },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  queries.length = 0;
  transactionMock.mockReset();
  authMock.mockResolvedValue({ userId: "user_1" });
});

describe("saveCourseAction", () => {
  it("rejects signed-out requests before touching the database", async () => {
    authMock.mockResolvedValue({ userId: null });

    await expect(saveCourseAction(course())).rejects.toThrow("Unauthorized");
    expect(transactionMock).not.toHaveBeenCalled();
  });

  it.each([
    ["a non-UUID id", { id: "1; DROP TABLE courses" }],
    ["a weight over 100%", { items: [{ id: crypto.randomUUID(), kind: "test", name: "x", score: 1, weight: 150 }] }],
    ["an unknown status", { status: "archived" }],
    ["a title longer than the column", { title: "x".repeat(256) }],
  ] as const)("rejects %s", async (_label, overrides) => {
    await expect(saveCourseAction(course(overrides as Partial<Course>))).rejects.toThrow();
    expect(transactionMock).not.toHaveBeenCalled();
  });

  it("writes the course and all its items in one user-scoped transaction", async () => {
    const c = course();
    transactionMock.mockResolvedValue([[{ id: c.id }], [], []]);

    await saveCourseAction(c);

    expect(transactionMock).toHaveBeenCalledTimes(1);
    const [statements] = transactionMock.mock.calls[0] as [Query[]];
    expect(statements).toHaveLength(3);

    const [upsert, del, insert] = statements;
    expect(upsert.text).toContain("WHERE courses.user_id = EXCLUDED.user_id");
    for (const q of [del, insert]) {
      expect(q.text).toContain("c.user_id =");
      expect(q.values).toContain("user_1");
    }

    // One bulk insert carrying every item, in order, instead of one query per item.
    expect(insert.text).toContain("unnest(");
    expect(insert.values).toContainEqual(c.items.map((i) => i.id));
    expect(insert.values).toContainEqual([65.8, null]);
  });

  it("refuses to modify a course owned by another user", async () => {
    // The ownership check in the upsert's WHERE clause means no row comes back.
    transactionMock.mockResolvedValue([[], [], []]);

    await expect(saveCourseAction(course())).rejects.toThrow("Forbidden");
  });
});

describe("deleteCourseAction", () => {
  it("only deletes the signed-in user's course", async () => {
    const id = crypto.randomUUID();

    await deleteCourseAction(id);

    expect(queries).toHaveLength(1);
    expect(queries[0].text).toContain("user_id =");
    expect(queries[0].values).toEqual([id, "user_1"]);
  });

  it("rejects ids that are not UUIDs", async () => {
    await expect(deleteCourseAction("../../etc")).rejects.toThrow();
    expect(queries).toHaveLength(0);
  });
});
