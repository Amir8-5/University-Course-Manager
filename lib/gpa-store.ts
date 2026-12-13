"use client";

import { create } from "zustand";
import type { GpaScaleType, GradeRow, GpaScaleConfig } from "./gpa-scales";
import { DEFAULT_4_SCALE, DEFAULT_9_SCALE } from "./gpa-scales";
import { getRepository } from "./store";

type GpaScaleState = GpaScaleConfig & {
  setScaleType: (type: GpaScaleType) => void;
  updateGradeRow: (index: number, patch: Partial<Pick<GradeRow, "minPercent">>) => void;
  resetToDefaults: () => void;
};

function save(scaleType: GpaScaleType, grades: GradeRow[]) {
  getRepository().saveGpaScale({ scaleType, grades }).catch(console.error);
}

export function defaultsForScale(type: GpaScaleType): GradeRow[] {
  return type === "9.0"
    ? DEFAULT_9_SCALE.map((r) => ({ ...r }))
    : DEFAULT_4_SCALE.map((r) => ({ ...r }));
}

export const useGpaScaleStore = create<GpaScaleState>()((set, get) => ({
  scaleType: "4.0" as GpaScaleType,
  grades: defaultsForScale("4.0"),

  setScaleType: (type) => {
    const grades = defaultsForScale(type);
    set({ scaleType: type, grades });
    save(type, grades);
  },

  updateGradeRow: (index, patch) => {
    set((s) => {
      const grades = s.grades.map((g, i) => {
        if (i !== index) return g;
        return { ...g, ...patch };
      });
      return { grades };
    });
    save(get().scaleType, get().grades);
  },

  resetToDefaults: () => {
    const grades = defaultsForScale(get().scaleType);
    set({ grades });
    save(get().scaleType, grades);
  },
}));
