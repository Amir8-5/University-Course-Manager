"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import type { LibraryEntryDetail } from "@/lib/library/types";
import { UseSchemeDialog } from "./UseSchemeDialog";

export function CopySchemeButton({
  entry,
  label = "Use this grading",
  primary = true,
}: {
  entry: LibraryEntryDetail;
  label?: string;
  primary?: boolean;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`win-btn text-xs ${primary ? "win-btn-primary" : ""}`}
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        {label}
      </button>
      {open ? <UseSchemeDialog entry={entry} initialDetail={entry} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
