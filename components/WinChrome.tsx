"use client";

import { useEffect } from "react";
import { X } from "lucide-react";
import { WinMoveButtons } from "./DraggableWindowBoard";

/** Decorative classic Win98 minimize / maximize / close indicators + move controls when inside a DraggableWindowBoard. */
export function WinDecorativeControls() {
  return (
    <div className="flex items-center gap-1 shrink-0">
      <WinMoveButtons />
      <div className="flex items-center gap-1 shrink-0" aria-hidden="true">
        <span className="win-ctrl-btn">_</span>
        <span className="win-ctrl-btn">□</span>
        <span className="win-ctrl-btn">×</span>
      </div>
    </div>
  );
}

/** Interactive close button for dialogs. */
export function WinCloseButton({
  onClick,
  label = "Close dialog",
}: {
  onClick: () => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="win-ctrl-btn shrink-0"
    >
      <X className="h-3.5 w-3.5 stroke-[3]" aria-hidden="true" />
    </button>
  );
}

/** Closes a modal when the Escape key is pressed. */
export function useEscapeKey(active: boolean, onEscape: () => void) {
  useEffect(() => {
    if (!active) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onEscape();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [active, onEscape]);
}
