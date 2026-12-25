/** Guest storage in localStorage, and the store saving through whichever repository is active. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeCourse, makeItem } from "./fixtures";

vi.mock("@/app/actions/db", () => ({
  saveCourseAction: vi.fn(async () => {}),
  deleteCourseAction: vi.fn(async () => {}),
  saveGpaScaleAction: vi.fn(async () => {}),
  saveTaskAction: vi.fn(async () => {}),
  deleteTaskAction: vi.fn(async () => {}),
  loadUserDataAction: vi.fn(async () => ({ courses: [], gpaScale: null, tasks: [] })),
}));

import { deleteCourseAction, saveCourseAction } from "@/app/actions/db";
import { GUEST_STORAGE_KEY, UNREADABLE_KEY, createBrowserRepository } from "@/lib/browser-repository";
import { defaultsForScale, useGpaScaleStore } from "@/lib/gpa-store";
import { accountRepository } from "@/lib/repository";
import { flushPendingSaves, setRepository, useCoursesStore } from "@/lib/store";

/** An in-memory Storage; `full` makes every write fail like a full or blocked localStorage. */
function memoryStorage() {
  const data = new Map<string, string>();
  const storage = {
    full: false,
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    removeItem: (k: string) => void data.delete(k),
    setItem(k: string, v: string) {
      if (storage.full) throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      data.set(k, v);
    },
  };
  return storage;
}

const course = (title: string) =>
  makeCourse({ title, code: `${title}H1`, items: [makeItem({ name: "Midterm", score: 80, weight: 40 })] });

describe("browser repository", () => {
  it("saves, updates, deletes and loads courses and the GPA scale", async () => {
    const storage = memoryStorage();
    const repo = createBrowserRepository(storage);
    const a = course("CSC311");
    const b = course("CSC369");

    await repo.saveCourse(a);
    await repo.saveCourse(b);
    await repo.saveCourse({ ...a, title: "Machine Learning" });
    await repo.deleteCourse(b.id);
    const scale = {
      scaleType: "9.0" as const,
      grades: defaultsForScale("9.0"),
      priorRecord: { credits: 8, gpa: 7.5 },
    };
    await repo.saveGpaScale(scale);

    const aWithTerm = { ...a, title: "Machine Learning", term: "Fall 2026" };
    await repo.saveCourse(aWithTerm);

    const loaded = await createBrowserRepository(storage).load();
    expect(loaded.courses).toEqual([aWithTerm]);
    expect(loaded.gpaScale).toEqual(scale);
    expect(loaded.problem).toBeNull();
  });

  it("loads legacy guest payloads without term, workStatus, tasks, or priorRecord cleanly", async () => {
    const storage = memoryStorage();
    const { term: _omitTerm, items, ...legacyRest } = course("CSC311");
    void _omitTerm;
    const legacyItems = items.map(({ workStatus: _omitWorkStatus, ...itemRest }) => {
      void _omitWorkStatus;
      return itemRest;
    });
    const legacyCourse = { ...legacyRest, items: legacyItems };
    const legacyScale = { scaleType: "4.0" as const, grades: defaultsForScale("4.0") };
    storage.setItem(
      GUEST_STORAGE_KEY,
      JSON.stringify({ version: 1, courses: [legacyCourse], gpaScale: legacyScale }),
    );

    const loaded = await createBrowserRepository(storage).load();
    expect(loaded.problem).toBeNull();
    expect(loaded.courses).toEqual([
      { ...legacyCourse, term: null, items: legacyItems.map((i) => ({ ...i, workStatus: "todo" })) },
    ]);
    expect(loaded.gpaScale).toEqual({ ...legacyScale, priorRecord: null });
    expect(loaded.tasks).toEqual([]);
  });

  it("starts empty when nothing is saved", async () => {
    expect(await createBrowserRepository(memoryStorage()).load()).toEqual({
      courses: [],
      gpaScale: null,
      tasks: [],
      problem: null,
    });
  });

  it("leaves out courses that fail validation without deleting them", async () => {
    const storage = memoryStorage();
    const good = course("CSC311");
    const bad = { ...course("CSC369"), creditHours: -3 };
    storage.setItem(GUEST_STORAGE_KEY, JSON.stringify({ version: 1, courses: [good, bad], gpaScale: { scaleType: "7.0" } }));
    const repo = createBrowserRepository(storage);

    const loaded = await repo.load();
    expect(loaded.courses).toEqual([good]);
    expect(loaded.gpaScale).toBeNull();
    expect(loaded.problem).toBe("1 course saved in this browser couldn't be read, so it isn't shown.");

    // Saving another course keeps the unreadable one as it was.
    await repo.saveCourse({ ...good, title: "Edited" });
    expect(JSON.parse(storage.getItem(GUEST_STORAGE_KEY)!).courses[1]).toEqual(bad);
  });

  it("keeps data it can't read before writing over it", async () => {
    const storage = memoryStorage();
    storage.setItem(GUEST_STORAGE_KEY, "{not json");
    const repo = createBrowserRepository(storage);

    expect((await repo.load()).problem).toBe("The courses saved in this browser couldn't be read.");
    await repo.saveCourse(course("CSC311"));
    expect(storage.getItem(UNREADABLE_KEY)).toBe("{not json");
    expect((await repo.load()).courses).toHaveLength(1);
  });

  it("explains a write the browser refuses", async () => {
    const storage = memoryStorage();
    storage.full = true;
    await expect(createBrowserRepository(storage).saveCourse(course("CSC311"))).rejects.toThrow(
      /Couldn't save in this browser/,
    );
  });
});

describe("store with a browser repository", () => {
  const storage = memoryStorage();

  beforeEach(() => {
    vi.useFakeTimers();
    storage.clear();
    setRepository(createBrowserRepository(storage));
    useCoursesStore.setState({ courses: [], ownerId: "guest", loadStatus: "ready", saveStatus: "idle" });
  });

  afterEach(async () => {
    await flushPendingSaves();
    vi.useRealTimers();
    setRepository(accountRepository);
  });

  it("saves edits and deletions in the browser, never through the Server Actions", async () => {
    expect(useCoursesStore.getState().storage).toBe("browser");
    const store = useCoursesStore.getState();
    store.addCourse({ title: "CSC311", code: "CSC311H1", creditHours: 0.5, status: "in_progress", finalPercent: null });
    store.addCourse({ title: "CSC369", code: "CSC369H1", creditHours: 0.5, status: "in_progress", finalPercent: null });
    await vi.runAllTimersAsync();

    const [first, second] = useCoursesStore.getState().courses;
    useCoursesStore.getState().addGradeItem(first.id, "test");
    useCoursesStore.getState().removeCourse(second.id);
    useGpaScaleStore.getState().setScaleType("9.0");
    await vi.runAllTimersAsync();

    const loaded = await createBrowserRepository(storage).load();
    expect(loaded.courses.map((c) => [c.title, c.items.length])).toEqual([["CSC311", 1]]);
    expect(loaded.gpaScale?.scaleType).toBe("9.0");
    expect(saveCourseAction).not.toHaveBeenCalled();
    expect(deleteCourseAction).not.toHaveBeenCalled();
  });

  it("shows a save error when the browser refuses the write", async () => {
    storage.full = true;
    useCoursesStore
      .getState()
      .addCourse({ title: "CSC311", code: "CSC311H1", creditHours: 0.5, status: "in_progress", finalPercent: null });
    await vi.runAllTimersAsync();
    storage.full = false;
    expect(useCoursesStore.getState().saveStatus).toBe("error");
  });
});
