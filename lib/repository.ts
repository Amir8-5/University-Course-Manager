import {
  deleteCourseAction,
  loadUserDataAction,
  saveCourseAction,
  saveGpaScaleAction,
} from "@/app/actions/db";
import type { GpaScaleConfig } from "./gpa-scales";
import type { Course } from "./types";

export type StoredData = {
  courses: Course[];
  gpaScale: GpaScaleConfig | null;
  /** Why some saved data couldn't be read, to show the user; null when everything loaded. */
  problem: string | null;
};

/** Where courses and the GPA scale are kept: the account's database, or this browser for a guest. */
export interface Repository {
  readonly kind: "account" | "browser";
  load(): Promise<StoredData>;
  saveCourse(course: Course): Promise<void>;
  deleteCourse(id: string): Promise<void>;
  saveGpaScale(scale: GpaScaleConfig): Promise<void>;
}

/** The signed-in user's data, through the Server Actions. */
export const accountRepository: Repository = {
  kind: "account",
  load: async () => ({ ...(await loadUserDataAction()), problem: null }),
  saveCourse: (course) => saveCourseAction(course),
  deleteCourse: (id) => deleteCourseAction(id),
  saveGpaScale: (scale) => saveGpaScaleAction(scale.scaleType, scale.grades, scale.priorRecord ?? null),
};
