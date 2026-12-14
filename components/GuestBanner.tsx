"use client";

import { SignInButton, SignUpButton } from "@clerk/nextjs";
import { useCoursesStore } from "@/lib/store";

/** Tells a guest where their courses are kept, with the way to an account. */
export function GuestBanner() {
  const guest = useCoursesStore((s) => s.storage === "browser" && s.ownerId === "guest");
  const notice = useCoursesStore((s) => s.loadNotice);
  if (!guest) return null;

  return (
    <div role="region" aria-label="Guest mode" className="border-b-2 border-[var(--win-dark)] bg-[var(--win-face-alt)]">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-6">
        <p className="text-sm font-medium">
          You&apos;re using Course Manager without an account. Your courses are kept in this browser only.
        </p>
        <div className="flex flex-wrap gap-2">
          <SignInButton mode="modal">
            <button type="button" className="win-btn">
              Sign in
            </button>
          </SignInButton>
          <SignUpButton mode="modal">
            <button type="button" className="win-btn win-btn-primary">
              Create account
            </button>
          </SignUpButton>
        </div>
      </div>
      {notice ? (
        <p role="alert" className="mx-auto max-w-5xl px-4 pb-2 text-sm font-semibold text-destructive sm:px-6">
          {notice}
        </p>
      ) : null}
    </div>
  );
}
