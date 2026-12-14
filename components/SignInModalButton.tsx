"use client";

import { SignInButton } from "@clerk/nextjs";
import { LogIn } from "lucide-react";

/**
 * Clerk's SignInButton needs exactly one child element, which a server component
 * can't hand it during server rendering. Creating the button here avoids that.
 */
export function SignInModalButton({ label = "Sign in", className = "win-btn" }: { label?: string; className?: string }) {
  return (
    <SignInButton mode="modal">
      <button type="button" className={className}>
        <LogIn className="h-4 w-4" aria-hidden="true" />
        {label}
      </button>
    </SignInButton>
  );
}
