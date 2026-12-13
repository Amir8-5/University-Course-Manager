"use client";

import { useEffect } from "react";
import { useAuth } from "@clerk/nextjs";
import { flushPendingSaves, hasPendingSaves, setRepository, useCoursesStore } from "@/lib/store";
import { defaultsForScale, useGpaScaleStore } from "@/lib/gpa-store";
import { accountRepository } from "@/lib/repository";

export function Providers({ children }: { children: React.ReactNode }) {
  const { isLoaded, isSignedIn, userId } = useAuth();

  useEffect(() => {
    if (!isLoaded) return;

    if (!isSignedIn || !userId) {
      useCoursesStore.getState().reset();
      // Local reset only: saving defaults for a signed-out visitor would just fail.
      useGpaScaleStore.setState({ scaleType: "4.0", grades: defaultsForScale("4.0") });
      return;
    }

    let cancelled = false;
    setRepository(accountRepository);
    useCoursesStore.getState().startLoading(userId);

    accountRepository
      .load()
      .then(({ courses, gpaScale, problem }) => {
        if (cancelled) return;
        useCoursesStore.getState().hydrate(courses, problem);
        if (gpaScale) {
          useGpaScaleStore.setState({
            scaleType: gpaScale.scaleType,
            // Letter lookup walks the table top-down, so keep it sorted highest first.
            grades: [...gpaScale.grades].sort((a, b) => b.minPercent - a.minPercent),
          });
        }
      })
      .catch((e) => {
        if (cancelled) return;
        console.error("Failed to load data", e);
        useCoursesStore.getState().setLoadError();
      });

    return () => {
      cancelled = true;
    };
  }, [isLoaded, isSignedIn, userId]);

  // Push debounced edits out before the tab is hidden or closed, and warn if some are still in flight.
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") void flushPendingSaves();
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!hasPendingSaves()) return;
      void flushPendingSaves();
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
