/**
 * A guest's courses and GPA scale, kept in this browser's localStorage under one
 * versioned key. Everything read back is checked against the same schemas the
 * server uses, since anything in localStorage can be edited by hand.
 */
import type { GpaScaleConfig } from "./gpa-scales";
import type { Repository, StoredData } from "./repository";
import type { Course } from "./types";
import { CourseSchema, GpaScaleSchema } from "./validation";

export const GUEST_STORAGE_KEY = "cm-guest-v1";
/** Where data that couldn't be read is kept before the key is written over. */
export const UNREADABLE_KEY = `${GUEST_STORAGE_KEY}-unreadable`;

/** Courses moved into an account per request; any more stay in the browser and are offered again. */
export const MAX_GUEST_COURSES_PER_MOVE = 50;

const VERSION = 1;

type Saved = { version: typeof VERSION; courses: unknown[]; gpaScale: unknown };

const empty = (): Saved => ({ version: VERSION, courses: [], gpaScale: null });

const SAVE_FAILED =
  "Couldn't save in this browser. Its storage may be full, or turned off in private browsing.";

/** What's under the key: the saved data, nothing yet, or something this version can't read. */
function read(storage: Storage): Saved | null | "unreadable" {
  const raw = storage.getItem(GUEST_STORAGE_KEY);
  if (raw === null) return null;
  try {
    const data = JSON.parse(raw);
    if (data && data.version === VERSION && Array.isArray(data.courses)) {
      return { version: VERSION, courses: data.courses, gpaScale: data.gpaScale ?? null };
    }
  } catch {
    // Falls through to "unreadable".
  }
  return "unreadable";
}

const idOf = (raw: unknown) => (raw && typeof raw === "object" ? (raw as { id?: unknown }).id : undefined);

export function createBrowserRepository(storage: Storage): Repository & { clear(): void } {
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

    /** Deletes the guest's courses and GPA scale from this browser. */
    clear() {
      storage.removeItem(GUEST_STORAGE_KEY);
    },

    async load(): Promise<StoredData> {
      const saved = read(storage);
      if (saved === null) return { courses: [], gpaScale: null, problem: null };
      if (saved === "unreadable") {
        return { courses: [], gpaScale: null, problem: "The courses saved in this browser couldn't be read." };
      }

      const courses: Course[] = [];
      let skipped = 0;
      for (const raw of saved.courses) {
        const parsed = CourseSchema.safeParse(raw);
        if (parsed.success) courses.push(parsed.data);
        else skipped += 1;
      }
      const scale = GpaScaleSchema.safeParse(saved.gpaScale);
      return {
        courses,
        gpaScale: scale.success ? scale.data : null,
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
      update((saved) => ({ ...saved, courses: saved.courses.filter((raw) => idOf(raw) !== id) }));
    },

    async saveGpaScale(scale: GpaScaleConfig) {
      update((saved) => ({ ...saved, gpaScale: scale }));
    },
  };
}
