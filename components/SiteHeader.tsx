import Link from "next/link";
import { Monitor, LogIn } from "lucide-react";
import { ThemeToggle } from "./ThemeToggle";
import { SaveIndicator } from "./SaveIndicator";
import { auth } from "@clerk/nextjs/server";
import { UserButton, SignInButton } from "@clerk/nextjs";

const clerkAppearance = {
  variables: {
    borderRadius: "0px",
  },
  elements: {
    card: "rounded-none",
    formButtonPrimary: "rounded-none",
    footerActionLink: "font-extrabold uppercase hover:underline",
    socialButtonsBlockButton: "rounded-none",
    input: "rounded-none",
    avatarBox: "rounded-none",
    userButtonPopoverCard: "rounded-none",
    userButtonPopoverActionButton: "rounded-none",
    badge: "rounded-none",
  },
};

export async function SiteHeader() {
  const { userId } = await auth();
  return (
    <header className="sticky top-0 z-40 border-b-2 border-[var(--win-dark)] bg-[var(--win-face)] shadow-[inset_0_2px_0_0_var(--win-highlight),inset_0_-2px_0_0_var(--win-shadow),0_3px_0_0_var(--win-drop)]">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-6">
        <Link
          href="/"
          className="win-btn win-btn-accent px-3 py-1.5 text-sm sm:text-base font-black tracking-tight"
        >
          <Monitor className="h-4 w-4 shrink-0 stroke-[2.5]" aria-hidden="true" />
          <span>Course Manager</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2.5">
          {userId ? <SaveIndicator /> : null}
          <ThemeToggle />
          {userId ? (
            <div className="win-status-pane py-0.5 px-1.5">
              <UserButton appearance={clerkAppearance} />
            </div>
          ) : (
            <SignInButton mode="modal">
              <button type="button" className="win-btn win-btn-primary">
                <LogIn className="h-4 w-4" aria-hidden="true" />
                Sign In
              </button>
            </SignInButton>
          )}
        </div>
      </div>
    </header>
  );
}
