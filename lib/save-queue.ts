export type SaveStatus = "idle" | "saving" | "saved" | "error";

type SaveQueueOptions<T> = {
  /** Persists the latest snapshot of one entity. */
  save: (snapshot: T) => Promise<void>;
  /** Reads the latest snapshot at save time; `undefined` means it was deleted. */
  getSnapshot: (id: string) => T | undefined;
  onStatusChange?: (status: SaveStatus) => void;
  /** Quiet period before a save starts, so a burst of edits becomes one write. */
  debounceMs?: number;
  /** Automatic retries after the first failure, with exponential backoff. */
  maxRetries?: number;
  retryBaseMs?: number;
};

/**
 * Coalesces rapid edits into one save per entity.
 *
 * - Edits inside the debounce window collapse into a single save.
 * - At most one save per entity is in flight; edits made meanwhile trigger
 *   exactly one follow-up save of the newest snapshot, never a backlog.
 * - Failures retry with backoff, then surface as `"error"` until retried.
 */
export function createSaveQueue<T>({
  save,
  getSnapshot,
  onStatusChange,
  debounceMs = 600,
  maxRetries = 2,
  retryBaseMs = 1000,
}: SaveQueueOptions<T>) {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const inFlight = new Map<string, Promise<void>>();
  const rerun = new Set<string>();
  const failed = new Set<string>();
  const attempts = new Map<string, number>();
  let everSaved = false;
  let lastStatus: SaveStatus = "idle";

  function status(): SaveStatus {
    if (timers.size > 0 || inFlight.size > 0) return "saving";
    if (failed.size > 0) return "error";
    return everSaved ? "saved" : "idle";
  }

  function emit() {
    const next = status();
    if (next !== lastStatus) {
      lastStatus = next;
      onStatusChange?.(next);
    }
  }

  function arm(id: string, delayMs: number) {
    clearTimeout(timers.get(id));
    timers.set(
      id,
      setTimeout(() => {
        timers.delete(id);
        void run(id);
      }, delayMs),
    );
    emit();
  }

  function run(id: string): Promise<void> {
    const current = inFlight.get(id);
    if (current) {
      rerun.add(id);
      return current;
    }
    const snapshot = getSnapshot(id);
    if (snapshot === undefined) {
      emit();
      return Promise.resolve();
    }

    const task = (async () => {
      let retryDelay: number | null = null;
      try {
        await save(snapshot);
        everSaved = true;
        failed.delete(id);
        attempts.delete(id);
      } catch (err) {
        const n = attempts.get(id) ?? 0;
        if (n < maxRetries) {
          attempts.set(id, n + 1);
          retryDelay = retryBaseMs * 2 ** n;
        } else {
          console.error(`Save failed for ${id}`, err);
          attempts.delete(id);
          failed.add(id);
        }
      } finally {
        inFlight.delete(id);
      }

      if (rerun.delete(id)) {
        // Newer edits arrived while saving: write the newest snapshot instead of retrying the old one.
        await run(id);
      } else if (retryDelay !== null) {
        arm(id, retryDelay);
      } else {
        emit();
      }
    })();

    inFlight.set(id, task);
    emit();
    return task;
  }

  /** Queue a save after the debounce window (or `delayMs`). Resets retries. */
  function schedule(id: string, delayMs = debounceMs) {
    failed.delete(id);
    attempts.delete(id);
    arm(id, delayMs);
  }

  return {
    schedule,

    /**
     * Drop any pending save, e.g. because the entity was deleted. Says whether there were
     * unsaved edits, and when a save that had already started is over (it can't be recalled).
     */
    cancel(id: string): { hadPending: boolean; inFlight: Promise<void> } {
      const hadPending = timers.has(id) || rerun.has(id) || failed.has(id) || inFlight.has(id);
      const running = inFlight.get(id) ?? Promise.resolve();
      clearTimeout(timers.get(id));
      timers.delete(id);
      rerun.delete(id);
      failed.delete(id);
      attempts.delete(id);
      emit();
      return { hadPending, inFlight: running };
    },

    /** Start every pending save now (used when the page is being hidden or closed). */
    flushAll(): Promise<void> {
      const ids = [...timers.keys()];
      for (const id of ids) {
        clearTimeout(timers.get(id));
        timers.delete(id);
      }
      return Promise.all([...ids.map((id) => run(id)), ...inFlight.values()]).then(() => {});
    },

    /** Retry every save that ran out of automatic retries. */
    retryFailed() {
      for (const id of [...failed]) schedule(id, 0);
    },

    hasPending(): boolean {
      return timers.size > 0 || inFlight.size > 0;
    },

    status,
  };
}
