"use client";

import { useEffect } from "react";
import { useAuth } from "@clerk/nextjs";
import { flushPendingSaves, hasPendingSaves, setRepository, useCoursesStore } from "@/lib/store";
import { defaultsForScale, useGpaScaleStore } from "@/lib/gpa-store";
import { loadCourses } from "@/lib/load-courses";
import { accountRepository } from "@/lib/repository";
import { createBrowserRepository } from "@/lib/browser-repository";
import { endGuestAction } from "@/app/actions/guest";

const defaultScale = () => ({ scaleType: "4.0" as const, grades: defaultsForScale("4.0") });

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
      await flushPendingSaves().catch(() => {});
      if (cancelled) return;

      if (owner === "visitor") {
        setRepository(accountRepository);
        useCoursesStore.getState().reset();
        useGpaScaleStore.setState(defaultScale());
        return;
      }

      const repository = owner === "guest" ? createBrowserRepository(window.localStorage) : accountRepository;
      await loadCourses(repository, owner, () => cancelled);
    })();

    return () => {
      cancelled = true;
    };
  }, [owner]);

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
