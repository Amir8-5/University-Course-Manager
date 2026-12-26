"use client";

import { create } from "zustand";
import type { Course, CourseGrading, GradeItem, GradeItemKind } from "./types";
import type { Category } from "./grading/types";
import { accountRepository, type Repository } from "./repository";
import { currentGradePercent } from "./grades";
import { emptyGrading, pruneGrading } from "./grading/course";
import { isIsoDate } from "./iso-date";
import { createSaveQueue, type SaveStatus } from "./save-queue";
import { COURSE_LIMITS, applyImport, importProblem, type ImportMode } from "./syllabus/apply";
import { withFreshIds } from "./syllabus/fresh-ids";
import type { CourseImport } from "./syllabus/to-course";

export type LoadStatus = "loading" | "ready" | "error";

type AddCourseInput = {
  title: string;
  code: string;
  creditHours: number;
  status: Course["status"];
  term?: string | null;
  finalPercent: number | null;
};

type CoursesState = {
  courses: Course[];
  /** Clerk user id the loaded courses belong to, or "guest". */
  ownerId: string | null;
  /** Where edits are saved: the account, or this browser for a guest. */
  storage: Repository["kind"];
  loadStatus: LoadStatus;
  /** Why some saved courses couldn't be loaded, to show the user. */
  loadNotice: string | null;
  saveStatus: SaveStatus;
  startLoading: (ownerId: string) => void;
  hydrate: (remote: Course[], notice?: string | null) => void;
  setLoadError: () => void;
  reset: () => void;
  /** Returns the new course's ID. */
  addCourse: (input: AddCourseInput) => string;
  /** Creates a course with an imported grading scheme (fresh ids) in one save. Returns the new course id. */
  addCourseFromImport: (
    input: { title: string; code: string; creditHours: number; term?: string | null },
    imp: CourseImport,
  ) => string;
  removeCourse: (id: string) => void;
  updateCourseMeta: (
    id: string,
    patch: Partial<
      Pick<Course, "title" | "code" | "creditHours" | "status" | "term" | "finalPercent" | "passFail">
    >,
  ) => void;
  /** Marks all in-progress courses in the given term as completed. Returns count completed. */
  completeTerm: (term: string | null) => number;
  addGradeItem: (courseId: string, kind?: GradeItemKind, categoryId?: string | null) => void;
  addImportedGradeItem: (
    courseId: string,
    fields: {
      name: string;
      dueDate: string | null;
      kind?: GradeItemKind;
      score?: number | null;
      possible?: number | null;
    },
  ) => void;
  updateGradeItem: (
    courseId: string,
    itemId: string,
    patch: Partial<Omit<GradeItem, "id">>,
  ) => void;
  addCategory: (courseId: string) => void;
  updateCategory: (courseId: string, categoryId: string, patch: Partial<Omit<Category, "id">>) => void;
  /** Removes a category and the items in it. */
  removeCategory: (courseId: string, categoryId: string) => void;
  /** Schemes, final-exam rule and bonus. */
  updateGrading: (courseId: string, patch: Partial<Omit<CourseGrading, "categories">>) => void;
  removeGradeItem: (courseId: string, itemId: string) => void;
  /** Imports a syllabus's grading scheme. Returns why it couldn't, or null once it's done. */
  importSyllabus: (courseId: string, imp: CourseImport, mode: ImportMode) => string | null;
  retryFailedSaves: () => void;
};

function newId() {
  return crypto.randomUUID();
}

function newItem(fields: Partial<Omit<GradeItem, "id">> = {}): GradeItem {
  const score = fields.score ?? null;
  return {
    id: newId(),
    kind: "assignment",
    name: "",
    score: null,
    weight: 0,
    categoryId: null,
    possible: null,
    dueDate: null,
    workStatus: score !== null ? "graded" : "todo",
    ...fields,
  };
}

function clampNumber(n: unknown, min: number, max: number): number {
  const x = Number(n);
  return Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : min;
}

// The server rejects a whole course if one field is out of range, and then every later save of it
// fails too. So the store never holds a value `CourseSchema` (lib/validation.ts) would refuse.
const cleanTitle = (title: string) => title.trim().slice(0, 255) || "Untitled course";
const cleanCode = (code: string) => code.trim().slice(0, 50);
const cleanCredits = (credits: number) => clampNumber(credits, 0, 100);

/** Keeps an edited item within what the server accepts. */
function sanitizeItem(item: GradeItem, course: Pick<Course, "grading">): GradeItem {
  const possible = item.possible === null ? null : clampNumber(item.possible, 0, 1000);
  return {
    ...item,
    name: item.name.slice(0, 255),
    score: item.score === null || !Number.isFinite(Number(item.score)) ? null : clampNumber(item.score, 0, 1000),
    weight: clampNumber(item.weight, 0, 100),
    possible: possible !== null && possible > 0 ? possible : null,
    dueDate: item.dueDate !== null && isIsoDate(item.dueDate) ? item.dueDate : null,
    categoryId: course.grading.categories.some((c) => c.id === item.categoryId) ? item.categoryId : null,
  };
}

function sanitizeGrading(g: CourseGrading, items: GradeItem[]): CourseGrading {
  const rule = g.finalExamRule;
  return pruneGrading(
    {
      ...g,
      schemes: g.schemes.slice(0, 10).map((s) => ({
        ...s,
        name: s.name.slice(0, 255),
        weights: Object.fromEntries(Object.entries(s.weights).map(([id, w]) => [id, clampNumber(w, 0, 100)])),
      })),
      finalExamRule:
        rule === null
          ? null
          : {
              minPercent: clampNumber(rule.minPercent, 0, 100),
              capPercent: rule.capPercent === null ? null : clampNumber(rule.capPercent, 0, 100),
            },
      bonusPoints: clampNumber(g.bonusPoints, 0, 100),
    },
    items,
  );
}

function sanitizeCategory(c: Category): Category {
  const count = (n: number | undefined) => (n === undefined ? undefined : Math.round(clampNumber(n, 0, 500)));
  return {
    ...c,
    name: c.name.slice(0, 255),
    weight: clampNumber(c.weight, 0, 100),
    dropLowest: count(c.dropLowest),
    rankWeights: c.rankWeights?.length ? c.rankWeights.slice(0, 50).map((w) => clampNumber(w, 0, 100)) : undefined,
    expectedCount: count(c.expectedCount),
  };
}

/** Items and grading from an import, within what the server accepts. */
function sanitizeImported({ items, grading }: Pick<Course, "items" | "grading">): Pick<Course, "items" | "grading"> {
  const cleaned = { ...grading, categories: grading.categories.map(sanitizeCategory) };
  const cleanItems = items.map((i) => sanitizeItem(i, { grading: cleaned }));
  return { items: cleanItems, grading: sanitizeGrading(cleaned, cleanItems) };
}

function clampPercent(n: number | null): number | null {
  return n !== null && Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : null;
}

/** Calculated grade, rounded to 2 decimals, used to prefill the final % when a course is completed. */
function suggestedFinalPercent(course: Course): number | null {
  const avg = currentGradePercent(course);
  return avg === null ? null : Math.round(avg * 100) / 100;
}

let repository: Repository = accountRepository;

/** Sends saves to the account or to this browser. Set before loading a user's courses. */
export function setRepository(next: Repository) {
  repository = next;
  useCoursesStore.setState({ storage: next.kind });
}

export function getRepository(): Repository {
  return repository;
}

const saveQueue = createSaveQueue<Course>({
  save: (course) => repository.saveCourse(course),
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

  /** Applies an edit to an in-progress or planned course and queues its save. */
  const editInProgress = (courseId: string, edit: (c: Course) => Course) => {
    set((s) => ({
      courses: s.courses.map((c) =>
        c.id === courseId && (c.status === "in_progress" || c.status === "planned") ? edit(c) : c,
      ),
    }));
    touch(courseId);
  };

  return {
    courses: [],
    ownerId: null,
    storage: repository.kind,
    loadStatus: "loading",
    loadNotice: null,
    saveStatus: "idle",

    startLoading: (ownerId) =>
      set((s) =>
        s.ownerId === ownerId
          ? { loadStatus: "loading" }
          : { ownerId, courses: [], loadStatus: "loading", loadNotice: null },
      ),

    hydrate: (remote, notice = null) =>
      set((s) => {
        // Keep courses created locally before the fetch returned; their saves are already queued.
        const remoteIds = new Set(remote.map((c) => c.id));
        const localOnly = s.courses.filter((c) => !remoteIds.has(c.id));
        return { courses: [...remote, ...localOnly], loadStatus: "ready", loadNotice: notice };
      }),

    setLoadError: () => set({ loadStatus: "error" }),

    reset: () => set({ courses: [], ownerId: null, loadStatus: "ready", loadNotice: null }),

    addCourse: ({ title, code, creditHours, status, term, finalPercent }) => {
      const newCourse: Course = {
        id: newId(),
        title: cleanTitle(title),
        code: cleanCode(code),
        creditHours: cleanCredits(creditHours),
        status,
        term: term?.trim().slice(0, 32) || null,
        finalPercent: status === "completed" ? clampPercent(finalPercent) : null,
        passFail: false,
        grading: emptyGrading(),
        items: [],
      };
      set((s) => ({ courses: [...s.courses, newCourse] }));
      saveQueue.schedule(newCourse.id, 0);
      return newCourse.id;
    },

    addCourseFromImport: ({ title, code, creditHours, term }, imp) => {
      const id = newId();
      const fresh = withFreshIds(imp);
      const emptyBase = { items: [], grading: emptyGrading() };
      const { items, grading } = sanitizeImported(applyImport(emptyBase, fresh, "replace"));
      const newCourse: Course = {
        id,
        title: cleanTitle(title),
        code: cleanCode(code),
        creditHours: cleanCredits(creditHours),
        status: "in_progress",
        term: term?.trim().slice(0, 32) || null,
        finalPercent: null,
        passFail: false,
        grading,
        items,
      };
      set((s) => ({ courses: [...s.courses, newCourse] }));
      saveQueue.schedule(id, 0);
      return id;
    },

    removeCourse: (id) => {
      const before = get().courses;
      const index = before.findIndex((c) => c.id === id);
      if (index === -1) return;
      const removed = before[index];

      const repo = repository;
      const { hadPending, inFlight } = saveQueue.cancel(id);
      set((s) => ({ courses: s.courses.filter((c) => c.id !== id) }));
      // A save already on its way inserts the course if it lands after the delete, so let it finish first.
      void inFlight.then(() => repo.deleteCourse(id)).catch((err) => {
        console.error("Delete failed; restoring course", err);
        set((s) => {
          const courses = [...s.courses];
          courses.splice(Math.min(index, courses.length), 0, removed);
          return { courses, saveStatus: "error" };
        });
        // Cancelling dropped its unsaved edits, so queue them again.
        if (hadPending) saveQueue.schedule(id, 0);
      });
    },

    updateCourseMeta: (id, patch) => {
      set((s) => ({
        courses: s.courses.map((c) => {
          if (c.id !== id) return c;
          const status = patch.status ?? c.status;

          // Items are always kept: switching status only changes which grade drives the GPA.
          let finalPercent: number | null;
          if (status === "in_progress" || status === "planned") {
            finalPercent = null;
          } else if (patch.finalPercent !== undefined) {
            finalPercent = clampPercent(patch.finalPercent);
          } else if (c.status !== "completed") {
            finalPercent = c.finalPercent ?? suggestedFinalPercent(c);
          } else {
            finalPercent = c.finalPercent;
          }

          return {
            ...c,
            title: patch.title !== undefined ? cleanTitle(patch.title) : c.title,
            code: patch.code !== undefined ? cleanCode(patch.code) : c.code,
            creditHours: patch.creditHours !== undefined ? cleanCredits(patch.creditHours) : c.creditHours,
            status,
            term: patch.term !== undefined ? patch.term?.trim().slice(0, 32) || null : c.term,
            finalPercent,
            passFail: patch.passFail ?? c.passFail,
          };
        }),
      }));
      touch(id);
    },

    completeTerm: (term) => {
      const targets = get().courses.filter((c) => c.status === "in_progress" && c.term === term);
      if (targets.length === 0) return 0;
      const targetIds = new Set(targets.map((c) => c.id));
      set((s) => ({
        courses: s.courses.map((c) =>
          targetIds.has(c.id)
            ? {
                ...c,
                status: "completed" as const,
                finalPercent: c.finalPercent ?? suggestedFinalPercent(c),
              }
            : c,
        ),
      }));
      for (const id of targetIds) touch(id);
      return targets.length;
    },

    addGradeItem: (courseId, kind = "assignment", categoryId = null) => {
      editInProgress(courseId, (c) =>
        c.items.length >= COURSE_LIMITS.items
          ? c
          : { ...c, items: [...c.items, sanitizeItem(newItem({ kind, categoryId }), c)] },
      );
    },

    addImportedGradeItem: (courseId, fields) => {
      editInProgress(courseId, (c) => c.items.length >= COURSE_LIMITS.items ? c : ({
        ...c,
        items: [
          ...c.items,
          sanitizeItem(
            newItem({
              name: fields.name.trim().slice(0, 255) || "Untitled item",
              dueDate: fields.dueDate,
              kind: fields.kind ?? "assignment",
              score: fields.score ?? null,
              possible: fields.possible ?? null,
              workStatus: fields.score != null ? "graded" : "todo",
            }),
            c,
          ),
        ],
      }));
    },

    updateGradeItem: (courseId, itemId, patch) => {
      editInProgress(courseId, (c) => ({
        ...c,
        items: c.items.map((item) => {
          if (item.id !== itemId) return item;
          const sanitized = sanitizeItem({ ...item, ...patch }, c);
          if (patch.score !== undefined && patch.workStatus === undefined) {
            if (sanitized.score !== null) {
              sanitized.workStatus = "graded";
            } else if (item.workStatus === "graded") {
              sanitized.workStatus = "submitted";
            }
          }
          return sanitized;
        }),
      }));
    },

    addCategory: (courseId) => {
      editInProgress(courseId, (c) => c.grading.categories.length >= COURSE_LIMITS.categories ? c : ({
        ...c,
        grading: {
          ...c.grading,
          categories: [...c.grading.categories, { id: newId(), name: "", weight: 0 }],
        },
      }));
    },

    updateCategory: (courseId, categoryId, patch) => {
      editInProgress(courseId, (c) => ({
        ...c,
        grading: {
          ...c.grading,
          categories: c.grading.categories.map((cat) =>
            cat.id === categoryId ? sanitizeCategory({ ...cat, ...patch }) : cat,
          ),
        },
      }));
    },

    updateGrading: (courseId, patch) => {
      editInProgress(courseId, (c) => ({ ...c, grading: sanitizeGrading({ ...c.grading, ...patch }, c.items) }));
    },

    removeCategory: (courseId, categoryId) => {
      editInProgress(courseId, (c) => {
        const items = c.items.filter((i) => i.categoryId !== categoryId);
        const categories = c.grading.categories.filter((cat) => cat.id !== categoryId);
        return { ...c, items, grading: pruneGrading({ ...c.grading, categories }, items) };
      });
    },

    removeGradeItem: (courseId, itemId) => {
      editInProgress(courseId, (c) => {
        const items = c.items.filter((i) => i.id !== itemId);
        return { ...c, items, grading: pruneGrading(c.grading, items) };
      });
    },

    importSyllabus: (courseId, imp, mode) => {
      const course = get().courses.find((c) => c.id === courseId);
      if (!course || course.status === "completed") return "Only courses in progress can be edited.";
      const problem = importProblem(course, imp, mode);
      if (problem) return problem;
      editInProgress(courseId, (c) => ({ ...c, ...sanitizeImported(applyImport(c, imp, mode)) }));
      return null;
    },

    retryFailedSaves: () => {
      saveQueue.retryFailed();
      set({ saveStatus: saveQueue.status() });
    },
  };
});
