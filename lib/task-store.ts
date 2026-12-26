"use client";

import { create } from "zustand";
import { createSaveQueue, type SaveStatus } from "./save-queue";
import { isIsoDate } from "./iso-date";
import { getRepository, useCoursesStore } from "./store";
import type { StudentTask, TaskPriority, TaskStatus } from "./types";

type AddTaskInput = {
  title: string;
  courseId?: string | null;
  dueDate?: string | null;
  priority?: TaskPriority;
  notes?: string;
};

type TasksState = {
  tasks: StudentTask[];
  saveStatus: SaveStatus;
  hydrate: (remote: StudentTask[]) => void;
  reset: () => void;
  addTask: (input: AddTaskInput) => StudentTask;
  updateTask: (id: string, patch: Partial<Omit<StudentTask, "id">>) => void;
  cycleTaskStatus: (id: string) => void;
  removeTask: (id: string) => void;
  retryFailedSaves: () => void;
};

const NEXT_STATUS: Record<TaskStatus, TaskStatus> = {
  todo: "in_progress",
  in_progress: "done",
  done: "todo",
};

function sanitizeDueDate(dueDate: string | null | undefined): string | null {
  return dueDate != null && isIsoDate(dueDate) ? dueDate : null;
}

const taskSaveQueue = createSaveQueue<StudentTask>({
  save: (task) => {
    // Deleting a course unlinks its tasks in the database. A task still pointing at it would be refused.
    const linked = useCoursesStore.getState().courses.some((c) => c.id === task.courseId);
    return getRepository().saveTask(linked ? task : { ...task, courseId: null });
  },
  getSnapshot: (id) => useTasksStore.getState().tasks.find((t) => t.id === id),
  onStatusChange: (saveStatus) => useTasksStore.setState({ saveStatus }),
});

/** Start any debounced task saves right away (page hidden or closing). */
export function flushPendingTaskSaves() {
  return taskSaveQueue.flushAll();
}

export function hasPendingTaskSaves() {
  return taskSaveQueue.hasPending();
}

export const useTasksStore = create<TasksState>()((set, get) => ({
  tasks: [],
  saveStatus: "idle",

  hydrate: (remote) =>
    set((s) => {
      const remoteIds = new Set(remote.map((t) => t.id));
      const localOnly = s.tasks.filter((t) => !remoteIds.has(t.id));
      return { tasks: [...remote, ...localOnly] };
    }),

  reset: () => set({ tasks: [], saveStatus: "idle" }),

  addTask: ({ title, courseId = null, dueDate = null, priority = "medium", notes = "" }) => {
    const task: StudentTask = {
      id: crypto.randomUUID(),
      courseId,
      title: (title.trim() || "Untitled task").slice(0, 255),
      dueDate: sanitizeDueDate(dueDate),
      status: "todo",
      priority,
      notes: notes.slice(0, 2000),
    };
    set((s) => ({ tasks: [...s.tasks, task] }));
    taskSaveQueue.schedule(task.id, 0);
    return task;
  },

  updateTask: (id, patch) => {
    let changed = false;
    set((s) => ({
      tasks: s.tasks.map((t) => {
        if (t.id !== id) return t;
        changed = true;
        return {
          ...t,
          courseId: patch.courseId !== undefined ? patch.courseId : t.courseId,
          title:
            patch.title !== undefined
              ? (patch.title.trim() || t.title).slice(0, 255)
              : t.title,
          dueDate: patch.dueDate !== undefined ? sanitizeDueDate(patch.dueDate) : t.dueDate,
          status: patch.status ?? t.status,
          priority: patch.priority ?? t.priority,
          notes: patch.notes !== undefined ? patch.notes.slice(0, 2000) : t.notes,
        };
      }),
    }));
    if (changed) taskSaveQueue.schedule(id);
  },

  cycleTaskStatus: (id) => {
    const current = get().tasks.find((t) => t.id === id);
    if (!current) return;
    get().updateTask(id, { status: NEXT_STATUS[current.status] });
  },

  removeTask: (id) => {
    const before = get().tasks;
    const index = before.findIndex((t) => t.id === id);
    if (index === -1) return;
    const removed = before[index];

    const repo = getRepository();
    const { hadPending, inFlight } = taskSaveQueue.cancel(id);
    set((s) => ({ tasks: s.tasks.filter((t) => t.id !== id) }));
    // As with courses: a save landing after the delete would bring the task back.
    void inFlight
      .then(() => repo.deleteTask(id))
      .catch((err) => {
        console.error("Task delete failed; restoring task", err);
        set((s) => {
          const tasks = [...s.tasks];
          tasks.splice(Math.min(index, tasks.length), 0, removed);
          return { tasks, saveStatus: "error" };
        });
        if (hadPending) taskSaveQueue.schedule(id, 0);
      });
  },

  retryFailedSaves: () => {
    taskSaveQueue.retryFailed();
    set({ saveStatus: taskSaveQueue.status() });
  },
}));
