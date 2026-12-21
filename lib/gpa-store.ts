"use client";

import { create } from "zustand";
import type { GpaScaleType, GradeRow, GpaScaleConfig, PriorRecord } from "./gpa-scales";
import { defaultsForScaleType } from "./gpa-scales";
import { getRepository } from "./store";

type GpaScaleState = GpaScaleConfig & {
  priorRecord: PriorRecord | null;
  setScaleType: (type: GpaScaleType) => void;
  updateGradeRow: (
    index: number,
    patch: Partial<Pick<GradeRow, "minPercent" | "gpaPoints">>,
  ) => void;
  setPriorRecord: (prior: PriorRecord | null) => void;
  resetToDefaults: () => void;
};

function save(scaleType: GpaScaleType, grades: GradeRow[], priorRecord: PriorRecord | null) {
  getRepository().saveGpaScale({ scaleType, grades, priorRecord }).catch(console.error);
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

  setScaleType: (type) => {
    const grades = defaultsForScale(type);
    const priorRecord = get().priorRecord;
    set({ scaleType: type, grades });
    save(type, grades, priorRecord);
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
    const { scaleType, grades, priorRecord } = get();
    save(scaleType, grades, priorRecord);
  },

  setPriorRecord: (prior) => {
    const normalized =
      prior && Number.isFinite(prior.credits) && Number.isFinite(prior.gpa)
        ? { credits: clamp(prior.credits, 0, 1000), gpa: clamp(prior.gpa, 0, 100) }
        : null;
    set({ priorRecord: normalized });
    const { scaleType, grades } = get();
    save(scaleType, grades, normalized);
  },

  resetToDefaults: () => {
    const { scaleType, priorRecord } = get();
    const grades = defaultsForScale(scaleType);
    set({ grades });
    save(scaleType, grades, priorRecord);
  },
}));
