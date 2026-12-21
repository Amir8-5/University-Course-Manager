"use client";

import { useState } from "react";
import type { GradeItem, WorkStatus } from "@/lib/types";
import { useCoursesStore } from "@/lib/store";
import { Trash2, Pencil, Check } from "lucide-react";
import { WinNumberInput } from "./WinNumberInput";

type Props = {
  courseId: string;
  item: GradeItem;
  /** Weighted on its own (no category): shows type and weight columns. */
  standalone: boolean;
  /** Dropped by its category's drop-lowest rule. */
  dropped?: boolean;
};

const KIND_LABEL: Record<GradeItem["kind"], string> = {
  assignment: "Assignment",
  test: "Test",
  other: "Other",
};

const WORK_STATUS_LABEL: Record<WorkStatus, string> = {
  todo: "To Do",
  in_progress: "In Prog",
  submitted: "Submitted",
  graded: "Graded",
};

const WORK_STATUS_CLASS: Record<WorkStatus, string> = {
  todo: "border-[1.5px] border-[var(--win-dark)] bg-[var(--win-face-alt)] text-muted-foreground",
  in_progress: "win-pill-warn",
  submitted: "border-[1.5px] border-[var(--win-dark)] bg-accent text-accent-foreground",
  graded: "win-pill-success",
};

const NEXT_WORK_STATUS: Record<WorkStatus, WorkStatus> = {
  todo: "in_progress",
  in_progress: "submitted",
  submitted: "todo",
  graded: "todo",
};

const num = (v: string) => (v === "" ? null : Number(v));

function scoreLabel(item: GradeItem): string {
  if (item.score === null) return "—";
  if (item.possible === null) return `${item.score.toFixed(2)}%`;
  const pct = (item.score / item.possible) * 100;
  return `${item.score} / ${item.possible} (${pct.toFixed(1)}%)`;
}

function dueLabel(date: string | null): string {
  if (!date) return "—";
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function GradeItemRow({ courseId, item, standalone, dropped = false }: Props) {
  const updateGradeItem = useCoursesStore((s) => s.updateGradeItem);
  const removeGradeItem = useCoursesStore((s) => s.removeGradeItem);
  const [isEditing, setIsEditing] = useState(item.name === "");
  const update = (patch: Partial<Omit<GradeItem, "id">>) => updateGradeItem(courseId, item.id, patch);

  return (
    <tr className="group border-b border-[var(--win-shadow)] last:border-0 transition-colors">
      {standalone ? (
        <td className="py-3 pl-4 pr-2 align-middle">
          {isEditing ? (
            <select
              value={item.kind}
              onChange={(e) => update({ kind: e.target.value as GradeItem["kind"] })}
              aria-label="Item type"
              className="win-input w-full min-w-[8rem] uppercase"
            >
              <option value="assignment">Assignment</option>
              <option value="test">Test</option>
              <option value="other">Other</option>
            </select>
          ) : (
            <span className="inline-block border border-[var(--win-dark)] bg-[var(--win-face-alt)] px-2 py-0.5 font-mono text-xs font-extrabold uppercase text-foreground">
              {KIND_LABEL[item.kind]}
            </span>
          )}
        </td>
      ) : null}

      <td className={`py-3 px-2 align-middle ${standalone ? "" : "pl-4"}`}>
        {isEditing ? (
          <input
            value={item.name}
            onChange={(e) => update({ name: e.target.value })}
            placeholder="Name"
            aria-label="Item name"
            className="win-input w-full min-w-[8rem]"
          />
        ) : (
          <span className={item.name ? "font-bold text-foreground" : "italic text-muted-foreground"}>
            {item.name || "Unnamed item"}
          </span>
        )}
      </td>

      <td className="py-3 px-2 align-middle">
        {isEditing ? (
          <div className="flex items-center gap-1.5">
            <WinNumberInput
              min={0}
              step="any"
              buttonStep={1}
              value={item.score ?? ""}
              onValueChange={(v) => update({ score: num(v) })}
              placeholder={item.possible === null ? "%" : "Score"}
              aria-label="Score"
              className="w-24"
            />
            <span className="font-mono font-bold text-muted-foreground" aria-hidden="true">/</span>
            <WinNumberInput
              min={0}
              step="any"
              buttonStep={1}
              value={item.possible ?? ""}
              onValueChange={(v) => update({ possible: num(v) })}
              placeholder="100"
              aria-label="Out of"
              title="Points possible (leave blank to enter a percentage)"
              className="w-24"
            />
          </div>
        ) : (
          <span className={`font-mono font-bold tabular-nums ${dropped ? "text-muted-foreground line-through" : "text-foreground"}`}>
            {scoreLabel(item)}
          </span>
        )}
        {dropped && !isEditing ? (
          <span className="win-pill-warn ml-2 inline-block px-1.5 py-0.5 font-mono text-[11px] font-black uppercase">
            Dropped
          </span>
        ) : null}
      </td>

      {standalone ? (
        <td className="py-3 px-2 align-middle">
          {isEditing ? (
            <WinNumberInput
              min={0}
              max={100}
              step="any"
              buttonStep={1}
              value={item.weight}
              onValueChange={(v) => update({ weight: Number(v) })}
              placeholder="Weight"
              aria-label="Weight"
              className="w-24"
            />
          ) : (
            <span className="font-mono font-bold tabular-nums text-foreground">
              {item.weight.toFixed(2)}%
            </span>
          )}
        </td>
      ) : null}

      <td className="py-3 px-2 align-middle">
        {isEditing ? (
          <input
            type="date"
            value={item.dueDate ?? ""}
            onChange={(e) => update({ dueDate: e.target.value || null })}
            aria-label="Due date"
            className="win-input w-full max-w-[10rem] font-mono"
          />
        ) : (
          <span className="font-mono text-xs font-bold tabular-nums text-muted-foreground">
            {dueLabel(item.dueDate)}
          </span>
        )}
      </td>

      <td className="py-3 px-2 align-middle">
        {isEditing ? (
          <select
            value={item.workStatus}
            onChange={(e) => update({ workStatus: e.target.value as WorkStatus })}
            aria-label="Work status"
            className="win-input w-full min-w-[7rem] text-xs font-bold uppercase"
          >
            <option value="todo">To Do</option>
            <option value="in_progress">In Prog</option>
            <option value="submitted">Submitted</option>
            <option value="graded">Graded</option>
          </select>
        ) : item.score !== null && item.workStatus === "graded" ? (
          <span
            className={`inline-block px-2 py-0.5 font-mono text-[11px] font-black uppercase ${WORK_STATUS_CLASS.graded}`}
            title="Score entered"
          >
            {WORK_STATUS_LABEL.graded}
          </span>
        ) : (
          <button
            type="button"
            onClick={() => update({ workStatus: NEXT_WORK_STATUS[item.workStatus] })}
            aria-label={`Status: ${WORK_STATUS_LABEL[item.workStatus]}. Click to cycle status`}
            title="Click to cycle status"
            className={`inline-block cursor-pointer px-2 py-0.5 font-mono text-[11px] font-black uppercase transition-opacity hover:opacity-85 ${WORK_STATUS_CLASS[item.workStatus]}`}
          >
            {WORK_STATUS_LABEL[item.workStatus]}
          </button>
        )}
      </td>

      <td className="py-3 pl-2 pr-4 align-middle text-right">
        <div className="flex justify-end gap-1.5">
          <button
            type="button"
            onClick={() => setIsEditing(!isEditing)}
            className={`win-btn win-btn-icon ${isEditing ? "win-btn-accent" : ""}`}
            title={isEditing ? "Save changes" : "Edit item"}
            aria-label={isEditing ? "Done editing" : `Edit ${item.name || "item"}`}
          >
            {isEditing ? (
              <Check className="h-4 w-4 stroke-[2.5]" aria-hidden="true" />
            ) : (
              <Pencil className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              const hasData = item.name.trim() !== "" || item.score !== null;
              if (hasData && !window.confirm(`Delete ${item.name || "this item"}?`)) return;
              removeGradeItem(courseId, item.id);
            }}
            className="win-btn win-btn-danger win-btn-icon"
            title="Remove item"
            aria-label={`Delete ${item.name || "item"}`}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </td>
    </tr>
  );
}
