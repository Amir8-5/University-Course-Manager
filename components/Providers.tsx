"use client";

import { useEffect } from "react";
import { useAuth } from "@clerk/nextjs";
import { flushPendingSaves, hasPendingSaves, setRepository, useCoursesStore } from "@/lib/store";
import { flushPendingTaskSaves, hasPendingTaskSaves, useTasksStore } from "@/lib/task-store";
import {
  defaultsForScale,
  flushPendingScaleSaves,
  hasPendingScaleSaves,
  useGpaScaleStore,
} from "@/lib/gpa-store";
import { accountRepository } from "@/lib/repository";
import { createBrowserRepository } from "@/lib/browser-repository";
import { endGuestAction } from "@/app/actions/guest";

const defaultScale = () => ({
  scaleType: "4.0" as const,
  grades: defaultsForScale("4.0"),
  priorRecord: null,
});

const flushEverything = () =>
  Promise.all([flushPendingSaves(), flushPendingTaskSaves(), flushPendingScaleSaves()]);

/**
 * Loads the courses for whoever is here: a signed-in user from their account, a
 * guest (`guest`, from the cookie) from this browser, and nobody for a visitor.
 */
export function Providers({ children, guest }: { children: React.ReactNode; guest: boolean }) {
  const { isLoaded, isSignedIn, userId } = useAuth();
  const owner = !isLoaded ? null : isSignedIn && userId ? userId : guest ? "guest" : "visitor";

  // Signing in ends guest mode, so that signing out later leads to the landing page.
  useEffect(() => {
    if (isSignedIn && guest) void endGuestAction();
  }, [isSignedIn, guest]);

  useEffect(() => {
    if (owner === null) return;

    let cancelled = false;
    void (async () => {
      // Edits still waiting to save go where they were made before the repository changes.
      await flushEverything().catch(() => {});
      if (cancelled) return;

      if (owner === "visitor") {
        setRepository(accountRepository);
        useCoursesStore.getState().reset();
        useTasksStore.getState().reset();
        useGpaScaleStore.setState(defaultScale());
        return;
      }

      const repository = owner === "guest" ? createBrowserRepository(window.localStorage) : accountRepository;
      setRepository(repository);
      useCoursesStore.getState().startLoading(owner);
      useTasksStore.getState().reset();
      try {
        const { courses, gpaScale, tasks, problem } = await repository.load();
        if (cancelled) return;
        useCoursesStore.getState().hydrate(courses, problem);
        useTasksStore.getState().hydrate(tasks);
        useGpaScaleStore.setState(
          gpaScale
            ? {
                scaleType: gpaScale.scaleType,
                // Letter lookup walks the table top-down, so keep it sorted highest first.
                grades: [...gpaScale.grades].sort((a, b) => b.minPercent - a.minPercent),
                priorRecord: gpaScale.priorRecord ?? null,
              }
            : defaultScale(),
        );
      } catch (e) {
        if (cancelled) return;
        console.error("Failed to load data", e);
        useCoursesStore.getState().setLoadError();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [owner]);

  // Push debounced edits out before the tab is hidden or closed, and warn if some are still in flight.
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        void flushEverything();
      }
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!hasPendingSaves() && !hasPendingTaskSaves() && !hasPendingScaleSaves()) return;
      void flushEverything();
      e.preventDefault();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, []);

  return <>{children}</>;
}
