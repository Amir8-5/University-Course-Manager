"use client";

import { AlertTriangle, RotateCcw } from "lucide-react";
import { WinDecorativeControls } from "./WinChrome";

export function LoadError() {
  return (
    <main id="main-content" className="mx-auto w-full max-w-xl flex-1 px-4 py-16 sm:px-6">
      <div className="win-window" role="alert">
        <div className="win-titlebar bg-destructive" style={{ background: "linear-gradient(90deg, #991b1b 0%, #dc2626 100%)" }}>
          <span className="flex items-center gap-2 text-xs font-mono">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            SYSTEM_ERROR.EXE
          </span>
          <WinDecorativeControls />
        </div>
        <div className="p-6 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center border-2 border-[var(--win-dark)] bg-[var(--win-danger-bg)] text-[var(--win-danger-text)]">
            <AlertTriangle className="h-7 w-7" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-black uppercase tracking-tight text-foreground">
            Couldn&apos;t load your courses
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Check your connection and try again.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="win-btn win-btn-primary mt-6"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Try again
          </button>
        </div>
      </div>
    </main>
  );
}
