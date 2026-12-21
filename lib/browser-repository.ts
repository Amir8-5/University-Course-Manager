/**
 * A guest's courses and GPA scale, kept in this browser's localStorage under one
 * versioned key. Everything read back is checked against the same schemas the
 * server uses, since anything in localStorage can be edited by hand.
 */
import type { GpaScaleConfig } from "./gpa-scales";
import type { Repository, StoredData } from "./repository";
import type { Course, StudentTask } from "./types";
import { CourseSchema, GpaScaleSchema, StudentTaskSchema } from "./validation";

export const GUEST_STORAGE_KEY = "cm-guest-v1";
/** Where data that couldn't be read is kept before the key is written over. */
export const UNREADABLE_KEY = `${GUEST_STORAGE_KEY}-unreadable`;

const VERSION = 1;

type Saved = { version: typeof VERSION; courses: unknown[]; gpaScale: unknown; tasks?: unknown[] };

const empty = (): Saved => ({ version: VERSION, courses: [], gpaScale: null, tasks: [] });

const SAVE_FAILED =
  "Couldn't save in this browser. Its storage may be full, or turned off in private browsing.";

/** What's under the key: the saved data, nothing yet, or something this version can't read. */
function read(storage: Storage): Saved | null | "unreadable" {
  const raw = storage.getItem(GUEST_STORAGE_KEY);
  if (raw === null) return null;
  try {
    const data = JSON.parse(raw);
    if (data && data.version === VERSION && Array.isArray(data.courses)) {
      return {
        version: VERSION,
        courses: data.courses,
        gpaScale: data.gpaScale ?? null,
        tasks: Array.isArray(data.tasks) ? data.tasks : [],
      };
    }
  } catch {
    // Falls through to "unreadable".
  }
  return "unreadable";
}

const idOf = (raw: unknown) => (raw && typeof raw === "object" ? (raw as { id?: unknown }).id : undefined);

export function createBrowserRepository(storage: Storage): Repository {
  /**
   * Reads, changes and writes the saved data. Courses that don't pass validation are
   * left as they are rather than dropped, so a save never deletes them.
   */
  function update(change: (saved: Saved) => Saved) {
    try {
      const saved = read(storage);
      if (saved === "unreadable") storage.setItem(UNREADABLE_KEY, storage.getItem(GUEST_STORAGE_KEY) ?? "");
      const base = saved === null || saved === "unreadable" ? empty() : saved;
      storage.setItem(GUEST_STORAGE_KEY, JSON.stringify(change(base)));
    } catch {
      throw new Error(SAVE_FAILED);
    }
  }

  return {
    kind: "browser",

    async load(): Promise<StoredData> {
      const saved = read(storage);
      if (saved === null) return { courses: [], gpaScale: null, tasks: [], problem: null };
      if (saved === "unreadable") {
        return { courses: [], gpaScale: null, tasks: [], problem: "The courses saved in this browser couldn't be read." };
      }

      const courses: Course[] = [];
      let skipped = 0;
      for (const raw of saved.courses) {
        const parsed = CourseSchema.safeParse(raw);
        if (parsed.success) courses.push(parsed.data);
        else skipped += 1;
      }

      const tasks: StudentTask[] = [];
      for (const raw of saved.tasks ?? []) {
        const parsed = StudentTaskSchema.safeParse(raw);
        if (parsed.success) tasks.push(parsed.data);
      }

      const scale = GpaScaleSchema.safeParse(saved.gpaScale);
      return {
        courses,
        gpaScale: scale.success ? scale.data : null,
        tasks,
        problem:
          skipped === 0
            ? null
            : skipped === 1
              ? "1 course saved in this browser couldn't be read, so it isn't shown."
              : `${skipped} courses saved in this browser couldn't be read, so they aren't shown.`,
      };
    },

    async saveCourse(course: Course) {
      update((saved) => {
        const index = saved.courses.findIndex((raw) => idOf(raw) === course.id);
        const courses = [...saved.courses];
        if (index === -1) courses.push(course);
        else courses[index] = course;
        return { ...saved, courses };
      });
    },

    async deleteCourse(id: string) {
      update((saved) => ({
        ...saved,
        courses: saved.courses.filter((raw) => idOf(raw) !== id),
        tasks: (saved.tasks ?? []).map((raw) =>
          raw && typeof raw === "object" && (raw as { courseId?: unknown }).courseId === id
            ? { ...raw, courseId: null }
            : raw,
        ),
      }));
    },

    async saveGpaScale(scale: GpaScaleConfig) {
      update((saved) => ({ ...saved, gpaScale: scale }));
    },

    async saveTask(task: StudentTask) {
      update((saved) => {
        const current = saved.tasks ?? [];
        const index = current.findIndex((raw) => idOf(raw) === task.id);
        const tasks = [...current];
        if (index === -1) tasks.push(task);
        else tasks[index] = task;
        return { ...saved, tasks };
      });
    },

    async deleteTask(id: string) {
      update((saved) => ({
        ...saved,
        tasks: (saved.tasks ?? []).filter((raw) => idOf(raw) !== id),
      }));
    },
  };
}
