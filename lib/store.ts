"use client";

import { create } from "zustand";
import type { Course, GradeItem, GradeItemKind } from "./types";
import { saveCourseAction, deleteCourseAction } from "@/app/actions/db";
import { currentGradePercent } from "./grades";
import { emptyGrading, pruneGrading } from "./grading/course";
import { createSaveQueue, type SaveStatus } from "./save-queue";

export type LoadStatus = "loading" | "ready" | "error";

type AddCourseInput = {
  title: string;
  code: string;
  creditHours: number;
  status: Course["status"];
  finalPercent: number | null;
};

type CoursesState = {
  courses: Course[];
  /** Clerk user id the loaded courses belong to. */
  ownerId: string | null;
  loadStatus: LoadStatus;
  saveStatus: SaveStatus;
  startLoading: (ownerId: string) => void;
  hydrate: (remote: Course[]) => void;
  setLoadError: () => void;
  reset: () => void;
  addCourse: (input: AddCourseInput) => void;
  removeCourse: (id: string) => void;
  updateCourseMeta: (
    id: string,
    patch: Partial<
      Pick<Course, "title" | "code" | "creditHours" | "status" | "finalPercent">
    >,
  ) => void;
  addGradeItem: (courseId: string, kind?: GradeItemKind) => void;
  updateGradeItem: (
    courseId: string,
    itemId: string,
    patch: Partial<Pick<GradeItem, "kind" | "name" | "score" | "weight">>,
  ) => void;
  removeGradeItem: (courseId: string, itemId: string) => void;
  importGradeItems: (
    courseId: string,
    rows: Array<{ name: string; kind: GradeItemKind; weight: number }>,
    mode: "append" | "replace",
  ) => void;
  retryFailedSaves: () => void;
};

function newId() {
  return crypto.randomUUID();
}

function newItem(fields: Partial<Omit<GradeItem, "id">> = {}): GradeItem {
  return {
    id: newId(),
    kind: "assignment",
    name: "",
    score: null,
    weight: 0,
    categoryId: null,
    possible: null,
    dueDate: null,
    ...fields,
  };
}

function clampPercent(n: number | null): number | null {
  return n !== null && Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : null;
}

/** Calculated grade, rounded to 2 decimals, used to prefill the final % when a course is completed. */
function suggestedFinalPercent(course: Course): number | null {
  const avg = currentGradePercent(course);
  return avg === null ? null : Math.round(avg * 100) / 100;
}

const saveQueue = createSaveQueue<Course>({
  save: (course) => saveCourseAction(course),
  getSnapshot: (id) => useCoursesStore.getState().courses.find((c) => c.id === id),
  onStatusChange: (saveStatus) => useCoursesStore.setState({ saveStatus }),
});

/** Start any debounced saves right away (page hidden or closing). */
export function flushPendingSaves() {
  return saveQueue.flushAll();
}

export function hasPendingSaves() {
  return saveQueue.hasPending();
}

export const useCoursesStore = create<CoursesState>()((set, get) => {
  const touch = (courseId: string) => saveQueue.schedule(courseId);

  return {
    courses: [],
    ownerId: null,
    loadStatus: "loading",
    saveStatus: "idle",

    startLoading: (ownerId) =>
      set((s) =>
        s.ownerId === ownerId
          ? { loadStatus: "loading" }
          : { ownerId, courses: [], loadStatus: "loading" },
      ),

    hydrate: (remote) =>
      set((s) => {
        // Keep courses created locally before the fetch returned; their saves are already queued.
        const remoteIds = new Set(remote.map((c) => c.id));
        const localOnly = s.courses.filter((c) => !remoteIds.has(c.id));
        return { courses: [...remote, ...localOnly], loadStatus: "ready" };
      }),

    setLoadError: () => set({ loadStatus: "error" }),

    reset: () => set({ courses: [], ownerId: null, loadStatus: "ready" }),

    addCourse: ({ title, code, creditHours, status, finalPercent }) => {
      const newCourse: Course = {
        id: newId(),
        title: title.trim() || "Untitled course",
        code: code.trim(),
        creditHours: Math.max(0, creditHours),
        status,
        finalPercent: status === "completed" ? clampPercent(finalPercent) : null,
        passFail: false,
        grading: emptyGrading(),
        items: [],
      };
      set((s) => ({ courses: [...s.courses, newCourse] }));
      saveQueue.schedule(newCourse.id, 0);
    },

    removeCourse: (id) => {
      const before = get().courses;
      const index = before.findIndex((c) => c.id === id);
      if (index === -1) return;
      const removed = before[index];

      saveQueue.cancel(id);
      set((s) => ({ courses: s.courses.filter((c) => c.id !== id) }));
      deleteCourseAction(id).catch((err) => {
        console.error("Delete failed; restoring course", err);
        set((s) => {
          const courses = [...s.courses];
          courses.splice(Math.min(index, courses.length), 0, removed);
          return { courses, saveStatus: "error" };
        });
      });
    },

    updateCourseMeta: (id, patch) => {
      set((s) => ({
        courses: s.courses.map((c) => {
          if (c.id !== id) return c;
          const status = patch.status ?? c.status;

          // Items are always kept: switching status only changes which grade drives the GPA.
          let finalPercent: number | null;
          if (status === "in_progress") {
            finalPercent = null;
          } else if (patch.finalPercent !== undefined) {
            finalPercent = clampPercent(patch.finalPercent);
          } else if (c.status === "in_progress") {
            finalPercent = c.finalPercent ?? suggestedFinalPercent(c);
          } else {
            finalPercent = c.finalPercent;
          }

          return {
            ...c,
            title:
              patch.title !== undefined
                ? patch.title.trim() || "Untitled course"
                : c.title,
            code: patch.code !== undefined ? patch.code.trim() : c.code,
            creditHours:
              patch.creditHours !== undefined
                ? Math.max(0, patch.creditHours)
                : c.creditHours,
            status,
            finalPercent,
          };
        }),
      }));
      touch(id);
    },

    addGradeItem: (courseId, kind = "assignment") => {
      set((s) => ({
        courses: s.courses.map((c) => {
          if (c.id !== courseId || c.status !== "in_progress") return c;
          return {
            ...c,
            items: [
              ...c.items,
              newItem({ kind }),
            ],
          };
        }),
      }));
      touch(courseId);
    },

    updateGradeItem: (courseId, itemId, patch) => {
      set((s) => ({
        courses: s.courses.map((c) => {
          if (c.id !== courseId || c.status !== "in_progress") return c;
          return {
            ...c,
            items: c.items.map((item) => {
              if (item.id !== itemId) return item;
              const next = { ...item, ...patch };
              if (patch.score !== undefined) {
                if (patch.score === null) next.score = null;
                else {
                  const n = Number(patch.score);
                  next.score = Number.isFinite(n)
                    ? Math.min(100, Math.max(0, n))
                    : null;
                }
              }
              if (patch.weight !== undefined) {
                const w = Number(patch.weight);
                next.weight = Number.isFinite(w) ? Math.min(100, Math.max(0, w)) : 0;
              }
              if (patch.name !== undefined) next.name = patch.name;
              if (patch.kind !== undefined) next.kind = patch.kind;
              return next;
            }),
          };
        }),
      }));
      touch(courseId);
    },

    removeGradeItem: (courseId, itemId) => {
      set((s) => ({
        courses: s.courses.map((c) => {
          if (c.id !== courseId || c.status !== "in_progress") return c;
          const items = c.items.filter((i) => i.id !== itemId);
          return { ...c, items, grading: pruneGrading(c.grading, items) };
        }),
      }));
      touch(courseId);
    },

    importGradeItems: (courseId, rows, mode) => {
      set((s) => ({
        courses: s.courses.map((c) => {
          if (c.id !== courseId || c.status !== "in_progress") return c;
          const newRows: GradeItem[] = rows.map((r) =>
            newItem({
              kind: r.kind,
              name: r.name.trim() || "Untitled",
              weight: Math.min(100, Math.max(0, Number.isFinite(r.weight) ? r.weight : 0)),
            }),
          );
          const items = mode === "replace" ? newRows : [...c.items, ...newRows];
          return { ...c, items, grading: pruneGrading(c.grading, items) };
        }),
      }));
      touch(courseId);
    },

    retryFailedSaves: () => {
      saveQueue.retryFailed();
      set({ saveStatus: saveQueue.status() });
    },
  };
});
