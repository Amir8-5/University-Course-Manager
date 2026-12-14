"use client";

import { defaultsForScale, useGpaScaleStore } from "./gpa-store";
import type { Repository } from "./repository";
import { setRepository, useCoursesStore } from "./store";

/** Points saves at `repository` and loads its courses and GPA scale into the stores. */
export async function loadCourses(repository: Repository, owner: string, isCancelled: () => boolean = () => false) {
  setRepository(repository);
  useCoursesStore.getState().startLoading(owner);
  try {
    const { courses, gpaScale, problem } = await repository.load();
    if (isCancelled()) return;
    useCoursesStore.getState().hydrate(courses, problem);
    useGpaScaleStore.setState(
      gpaScale
        ? {
            scaleType: gpaScale.scaleType,
            // Letter lookup walks the table top-down, so keep it sorted highest first.
            grades: [...gpaScale.grades].sort((a, b) => b.minPercent - a.minPercent),
          }
        : { scaleType: "4.0", grades: defaultsForScale("4.0") },
    );
  } catch (e) {
    if (isCancelled()) return;
    console.error("Failed to load data", e);
    useCoursesStore.getState().setLoadError();
  }
}
