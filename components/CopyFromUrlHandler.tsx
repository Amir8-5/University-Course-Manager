"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { IdSchema } from "@/lib/validation";
import type { LibraryEntryDetail } from "@/lib/library/types";
import { UseSchemeDialog } from "./UseSchemeDialog";

/**
 * Picks up `/?copy=<uuid>` after a signed-out visitor clicks "Use this grading"
 * on `/library` and then chose guest mode or signed in.
 */
export function CopyFromUrlHandler() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const copyId = searchParams.get("copy");
  const [entry, setEntry] = useState<LibraryEntryDetail | null>(null);

  useEffect(() => {
    if (!copyId || !IdSchema.safeParse(copyId).success) return;
    const ctrl = new AbortController();
    fetch(`/api/library/entries/${copyId}`, { signal: ctrl.signal })
      .then((res) => (res.ok ? (res.json() as Promise<LibraryEntryDetail>) : null))
      .then((data) => {
        if (data) setEntry(data);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [copyId]);

  const handleClose = () => {
    setEntry(null);
    router.replace("/", { scroll: false });
  };

  if (!entry) return null;
  return <UseSchemeDialog entry={entry} initialDetail={entry} onClose={handleClose} />;
}
