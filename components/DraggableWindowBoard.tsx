"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type ReactNode,
} from "react";
import { ArrowDown, ArrowUp, GripVertical, RotateCcw } from "lucide-react";

export type WindowMoveControls = {
  id: string;
  isFirst: boolean;
  topBar?: ReactNode;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onArmDrag: () => void;
  onDisarmDrag: () => void;
};

const WindowMoveContext = createContext<WindowMoveControls | null>(null);

export function useWindowMoveControls() {
  return useContext(WindowMoveContext);
}

/**
 * Renders the drag-grip badge on the left of a movable window's title bar
 * and optional ▲ / ▼ reorder buttons on the right.
 */
export function WinTitleDragGrip() {
  const ctx = useWindowMoveControls();
  if (!ctx) return null;
  return (
    <GripVertical
      className="h-4 w-4 shrink-0 opacity-80"
      aria-hidden="true"
    />
  );
}

export function WinMoveButtons() {
  const ctx = useWindowMoveControls();
  if (!ctx) return null;
  return (
    <div className="flex items-center gap-0.5 mr-1 shrink-0">
      <button
        type="button"
        disabled={!ctx.canMoveUp}
        onClick={(e) => {
          e.stopPropagation();
          ctx.onMoveUp();
        }}
        onMouseDown={(e) => e.stopPropagation()}
        aria-label="Move window up"
        title="Move window up"
        className="win-ctrl-btn disabled:opacity-40 disabled:cursor-not-allowed"
      >
        <ArrowUp className="h-3 w-3 stroke-[3]" aria-hidden="true" />
      </button>
      <button
        type="button"
        disabled={!ctx.canMoveDown}
        onClick={(e) => {
          e.stopPropagation();
          ctx.onMoveDown();
        }}
        onMouseDown={(e) => e.stopPropagation()}
        aria-label="Move window down"
        title="Move window down"
        className="win-ctrl-btn disabled:opacity-40 disabled:cursor-not-allowed"
      >
        <ArrowDown className="h-3 w-3 stroke-[3]" aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * Drop-in wrapper for `.win-titlebar` that arms drag-and-drop when grabbed
 * so inputs inside the window body remain selectable without triggering drags.
 */
export function WinTitleBar({
  children,
  className = "",
  suppressTopBar = false,
}: {
  children: ReactNode;
  className?: string;
  /** Set true if this window renders its own top-window bar (e.g. merged with other toolbar actions). */
  suppressTopBar?: boolean;
}) {
  const ctx = useWindowMoveControls();
  return (
    <>
      <div
        className={`win-titlebar ${ctx ? "win-drag-handle" : ""} ${className}`}
        onMouseDown={ctx ? ctx.onArmDrag : undefined}
        onMouseUp={ctx ? ctx.onDisarmDrag : undefined}
        title={ctx ? "Drag title bar to reorder window" : undefined}
      >
        {children}
      </div>
      {ctx?.isFirst && ctx.topBar && !suppressTopBar ? ctx.topBar : null}
    </>
  );
}

export type WindowBoardItem = {
  id: string;
  render: () => ReactNode;
};

function mergeOrder(saved: string[], validIds: string[]): string[] {
  const validSet = new Set(validIds);
  const kept = saved.filter((id) => validSet.has(id));
  const keptSet = new Set(kept);
  const missing = validIds.filter((id) => !keptSet.has(id));
  return [...kept, ...missing];
}

const neverChanges = () => () => {};

function readSavedOrder(storageKey: string): string | null {
  try {
    return localStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

function parseOrder(raw: string | null): string[] | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.every((x) => typeof x === "string")) {
      return parsed;
    }
  } catch {
    /* ignore */
  }
  return null;
}

function writeSavedOrder(storageKey: string, order: string[] | null) {
  if (typeof window === "undefined") return;
  try {
    if (order === null) localStorage.removeItem(storageKey);
    else localStorage.setItem(storageKey, JSON.stringify(order));
  } catch {
    /* ignore */
  }
}

export function DraggableWindowBoard({
  storageKey,
  items,
  topBar,
  className = "space-y-6",
}: {
  storageKey: string;
  items: WindowBoardItem[];
  /** Optional bar rendered inside whichever window is currently first (top). */
  topBar?: ReactNode;
  className?: string;
}) {
  const defaultIds = useMemo(() => items.map((i) => i.id), [items]);
  const storedOrder = useSyncExternalStore(neverChanges, () => readSavedOrder(storageKey), () => null);
  /** An order set since the page loaded; `order` is null after a reset. */
  const [changed, setChanged] = useState<{ storageKey: string; order: string[] | null } | null>(null);
  const savedOrder = useMemo(
    () => (changed?.storageKey === storageKey ? changed.order : parseOrder(storedOrder)),
    [changed, storageKey, storedOrder],
  );
  const [armedId, setArmedId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  const orderedIds = useMemo(
    () => (savedOrder ? mergeOrder(savedOrder, defaultIds) : defaultIds),
    [savedOrder, defaultIds],
  );

  const isCustomOrder = useMemo(
    () =>
      orderedIds.length === defaultIds.length &&
      orderedIds.some((id, idx) => id !== defaultIds[idx]),
    [orderedIds, defaultIds],
  );

  const commitOrder = useCallback(
    (next: string[]) => {
      setChanged({ storageKey, order: next });
      writeSavedOrder(storageKey, next);
    },
    [storageKey],
  );

  const moveBy = useCallback(
    (id: string, delta: -1 | 1) => {
      const idx = orderedIds.indexOf(id);
      const target = idx + delta;
      if (idx === -1 || target < 0 || target >= orderedIds.length) return;
      const next = [...orderedIds];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      commitOrder(next);
    },
    [orderedIds, commitOrder],
  );

  const reorderDrop = useCallback(
    (sourceId: string, targetId: string) => {
      if (!sourceId || sourceId === targetId) return;
      const from = orderedIds.indexOf(sourceId);
      const to = orderedIds.indexOf(targetId);
      if (from === -1 || to === -1) return;
      const next = [...orderedIds];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      commitOrder(next);
    },
    [orderedIds, commitOrder],
  );

  const resetOrder = () => {
    setChanged({ storageKey, order: null });
    writeSavedOrder(storageKey, null);
  };

  const itemMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  return (
    <div className={className}>
      {isCustomOrder ? (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={resetOrder}
            className="win-btn py-1 px-2.5 text-xs"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reset window order
          </button>
        </div>
      ) : null}

      {orderedIds.map((id, index) => {
        const item = itemMap.get(id);
        if (!item) return null;

        const isDragging = draggingId === id;
        const isOver = overId === id && draggingId !== null && draggingId !== id;

        const ctxValue: WindowMoveControls = {
          id,
          isFirst: index === 0,
          topBar,
          canMoveUp: index > 0,
          canMoveDown: index < orderedIds.length - 1,
          onMoveUp: () => moveBy(id, -1),
          onMoveDown: () => moveBy(id, 1),
          onArmDrag: () => setArmedId(id),
          onDisarmDrag: () => setArmedId((cur) => (cur === id ? null : cur)),
        };

        const handleDragStart = (e: DragEvent<HTMLDivElement>) => {
          setDraggingId(id);
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", id);
        };

        const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
          if (!draggingId) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          if (overId !== id) setOverId(id);
        };

        const handleDrop = (e: DragEvent<HTMLDivElement>) => {
          e.preventDefault();
          const sourceId = draggingId || e.dataTransfer.getData("text/plain");
          reorderDrop(sourceId, id);
          setDraggingId(null);
          setOverId(null);
          setArmedId(null);
        };

        const handleDragEnd = () => {
          setDraggingId(null);
          setOverId(null);
          setArmedId(null);
        };

        return (
          <WindowMoveContext.Provider key={id} value={ctxValue}>
            <div
              draggable={armedId === id || draggingId === id}
              onDragStart={handleDragStart}
              onDragOver={handleDragOver}
              onDragLeave={() => setOverId((cur) => (cur === id ? null : cur))}
              onDrop={handleDrop}
              onDragEnd={handleDragEnd}
              className={`transition-all duration-150 ${
                isDragging ? "win-card-dragging" : ""
              } ${isOver ? "win-card-drop-target" : ""}`}
            >
              {item.render()}
            </div>
          </WindowMoveContext.Provider>
        );
      })}
    </div>
  );
}
