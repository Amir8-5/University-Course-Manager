import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Course } from "@/lib/types";

vi.mock("@/app/actions/db", () => ({
  saveCourseAction: vi.fn(async () => {}),
  deleteCourseAction: vi.fn(async () => {}),
}));

import { saveCourseAction } from "@/app/actions/db";
import { flushPendingSaves, useCoursesStore } from "@/lib/store";

const save = vi.mocked(saveCourseAction);

function course(overrides: Partial<Course> = {}): Course {
  return {
    id: crypto.randomUUID(),
    title: "CSC311",
    code: "CSC311H1",
    creditHours: 0.5,
    status: "in_progress",
    finalPercent: null,
    items: [
      { id: crypto.randomUUID(), kind: "test", name: "Midterm", score: 80, weight: 30 },
      { id: crypto.randomUUID(), kind: "assignment", name: "A1", score: 90, weight: 20 },
      { id: crypto.randomUUID(), kind: "test", name: "Final", score: null, weight: 50 },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  useCoursesStore.setState({ courses: [], ownerId: "user_1", loadStatus: "ready", saveStatus: "idle" });
  save.mockClear();
});

afterEach(async () => {
  await flushPendingSaves();
  vi.useRealTimers();
});

describe("course status", () => {
  it("keeps grade items when a course is marked completed and pre-fills the calculated final %", () => {
    const c = course();
    useCoursesStore.setState({ courses: [c] });

    useCoursesStore.getState().updateCourseMeta(c.id, { status: "completed" });

    const updated = useCoursesStore.getState().courses[0];
    expect(updated.status).toBe("completed");
    expect(updated.items).toHaveLength(3);
    // (80*30 + 90*20) / 50 = 84
    expect(updated.finalPercent).toBe(84);
  });

  it("brings the items back when switched to in progress again", () => {
    const c = course();
    useCoursesStore.setState({ courses: [c] });
    const { updateCourseMeta } = useCoursesStore.getState();

    updateCourseMeta(c.id, { status: "completed" });
    updateCourseMeta(c.id, { status: "in_progress" });

    const updated = useCoursesStore.getState().courses[0];
    expect(updated.items.map((i) => i.name)).toEqual(["Midterm", "A1", "Final"]);
    expect(updated.finalPercent).toBeNull();
  });
});

describe("saving", () => {
  it("sends one save for a burst of keystrokes instead of one per keystroke", async () => {
    const c = course();
    useCoursesStore.setState({ courses: [c] });
    const itemId = c.items[0].id;
    const name = "Midterm 1 (two-stage, group part)";

    for (let i = 1; i <= name.length; i++) {
      useCoursesStore.getState().updateGradeItem(c.id, itemId, { name: name.slice(0, i) });
      await vi.advanceTimersByTimeAsync(50);
    }
    expect(save).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0].items[0].name).toBe(name);
    expect(useCoursesStore.getState().saveStatus).toBe("saved");
  });
});

describe("loading", () => {
  it("keeps courses created before the server response arrived", () => {
    const remote = course({ title: "From server" });
    const local = course({ title: "Added while loading" });
    useCoursesStore.setState({ courses: [local], loadStatus: "loading" });

    useCoursesStore.getState().hydrate([remote]);

    const { courses, loadStatus } = useCoursesStore.getState();
    expect(courses.map((c) => c.title)).toEqual(["From server", "Added while loading"]);
    expect(loadStatus).toBe("ready");
  });

  it("drops the previous user's courses when a different user signs in", () => {
    useCoursesStore.setState({ courses: [course()], ownerId: "user_1" });

    useCoursesStore.getState().startLoading("user_2");

    expect(useCoursesStore.getState().courses).toEqual([]);
    expect(useCoursesStore.getState().loadStatus).toBe("loading");
  });
});
