"use client";

import { create } from "zustand";
import type { GpaScaleType, GradeRow, GpaScaleConfig, PriorRecord } from "./gpa-scales";
import { defaultsForScaleType } from "./gpa-scales";
import { createSaveQueue, type SaveStatus } from "./save-queue";
import { getRepository } from "./store";

type GpaScaleState = GpaScaleConfig & {
  priorRecord: PriorRecord | null;
  saveStatus: SaveStatus;
  retryFailedSaves: () => void;
  setScaleType: (type: GpaScaleType) => void;
  updateGradeRow: (
    index: number,
    patch: Partial<Pick<GradeRow, "minPercent" | "gpaPoints">>,
  ) => void;
  setPriorRecord: (prior: PriorRecord | null) => void;
  resetToDefaults: () => void;
};

/** The scale is one record, saved through the same debounced, retrying queue as courses. */
const SCALE = "gpa-scale";
const scaleSaveQueue = createSaveQueue<GpaScaleConfig & { priorRecord: PriorRecord | null }>({
  save: (scale) => getRepository().saveGpaScale(scale),
  getSnapshot: () => {
    const { scaleType, grades, priorRecord } = useGpaScaleStore.getState();
    return { scaleType, grades, priorRecord };
  },
  onStatusChange: (saveStatus) => useGpaScaleStore.setState({ saveStatus }),
});
const save = () => scaleSaveQueue.schedule(SCALE);

export function flushPendingScaleSaves() {
  return scaleSaveQueue.flushAll();
}

export function hasPendingScaleSaves() {
  return scaleSaveQueue.hasPending();
}

export function defaultsForScale(type: GpaScaleType): GradeRow[] {
  return defaultsForScaleType(type);
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export const useGpaScaleStore = create<GpaScaleState>()((set, get) => ({
  scaleType: "4.0" as GpaScaleType,
  grades: defaultsForScale("4.0"),
  priorRecord: null,
  saveStatus: "idle",
  retryFailedSaves: () => scaleSaveQueue.retryFailed(),

  setScaleType: (type) => {
    set({ scaleType: type, grades: defaultsForScale(type) });
    save();
  },

  updateGradeRow: (index, patch) => {
    set((s) => {
      const grades = s.grades.map((g, i) => {
        if (i !== index) return g;
        const minPercent =
          patch.minPercent !== undefined && Number.isFinite(patch.minPercent)
            ? clamp(patch.minPercent, 0, 100)
            : g.minPercent;
        const gpaPoints =
          patch.gpaPoints !== undefined && Number.isFinite(patch.gpaPoints)
            ? clamp(patch.gpaPoints, 0, 100)
            : g.gpaPoints;
        return { ...g, minPercent, gpaPoints };
      });
      return { grades };
    });
    save();
  },

  setPriorRecord: (prior) => {
    const normalized =
      prior && Number.isFinite(prior.credits) && Number.isFinite(prior.gpa)
        ? { credits: clamp(prior.credits, 0, 1000), gpa: clamp(prior.gpa, 0, 100) }
        : null;
    set({ priorRecord: normalized });
    save();
  },

  resetToDefaults: () => {
    set({ grades: defaultsForScale(get().scaleType) });
    save();
  },
}));
