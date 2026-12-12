import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSaveQueue } from "@/lib/save-queue";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** Run due timers and let pending promise chains settle. */
const tick = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("createSaveQueue", () => {
  it("coalesces a burst of edits into one save of the newest snapshot", async () => {
    const data = new Map([["a", 0]]);
    const save = vi.fn<(snapshot: number) => Promise<void>>(async () => {});
    const q = createSaveQueue<number>({ save, getSnapshot: (id) => data.get(id), debounceMs: 500 });

    // 20 keystrokes, 100 ms apart: the debounce window never closes.
    for (let v = 1; v <= 20; v++) {
      data.set("a", v);
      q.schedule("a");
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(save).not.toHaveBeenCalled();
    expect(q.status()).toBe("saving");

    await vi.advanceTimersByTimeAsync(500);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(20);
    expect(q.status()).toBe("saved");
  });

  it("never runs two saves for one entity at once and follows up with the newest data", async () => {
    const data = new Map([["a", 1]]);
    const calls: Array<ReturnType<typeof deferred>> = [];
    const save = vi.fn<(snapshot: number) => Promise<void>>(() => {
      const d = deferred();
      calls.push(d);
      return d.promise;
    });
    const q = createSaveQueue<number>({ save, getSnapshot: (id) => data.get(id), debounceMs: 0 });

    q.schedule("a");
    await tick();
    expect(save).toHaveBeenCalledTimes(1);

    // Edits while the first save is still in flight.
    for (const v of [2, 3, 4]) {
      data.set("a", v);
      q.schedule("a");
      await tick();
    }
    expect(save).toHaveBeenCalledTimes(1);

    calls[0].resolve();
    await tick();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith(4);

    calls[1].resolve();
    await tick();
    expect(save).toHaveBeenCalledTimes(2);
    expect(q.hasPending()).toBe(false);
    expect(q.status()).toBe("saved");
  });

  it("retries with exponential backoff, then reports an error until retried", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const save = vi.fn<(snapshot: number) => Promise<void>>().mockRejectedValue(new Error("network"));
    const statuses: string[] = [];
    const q = createSaveQueue<number>({
      save,
      getSnapshot: () => 1,
      debounceMs: 0,
      maxRetries: 2,
      retryBaseMs: 1000,
      onStatusChange: (s) => statuses.push(s),
    });

    q.schedule("a");
    await tick();
    expect(save).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(999);
    expect(save).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(2); // retry after 1 s
    await vi.advanceTimersByTimeAsync(2000);
    expect(save).toHaveBeenCalledTimes(3); // retry after 2 s
    expect(q.status()).toBe("error");

    await vi.advanceTimersByTimeAsync(60_000);
    expect(save).toHaveBeenCalledTimes(3); // gave up

    save.mockResolvedValue(undefined);
    q.retryFailed();
    await tick();
    expect(save).toHaveBeenCalledTimes(4);
    expect(q.status()).toBe("saved");
    expect(statuses).toEqual(["saving", "error", "saving", "saved"]);
  });

  it("skips saves for entities that were cancelled or deleted", async () => {
    const data = new Map([["a", 1], ["b", 2]]);
    const save = vi.fn<(snapshot: number) => Promise<void>>(async () => {});
    const q = createSaveQueue<number>({ save, getSnapshot: (id) => data.get(id), debounceMs: 100 });

    q.schedule("a");
    q.cancel("a");
    q.schedule("b");
    data.delete("b");
    await vi.advanceTimersByTimeAsync(100);

    expect(save).not.toHaveBeenCalled();
    expect(q.hasPending()).toBe(false);
  });

  it("flushAll starts debounced saves immediately", async () => {
    const save = vi.fn<(snapshot: number) => Promise<void>>(async () => {});
    const q = createSaveQueue<number>({ save, getSnapshot: () => 7, debounceMs: 10_000 });

    q.schedule("a");
    q.schedule("b");
    await q.flushAll();

    expect(save).toHaveBeenCalledTimes(2);
    expect(q.hasPending()).toBe(false);
  });
});
