"use client";

import { useState } from "react";
import type { GradeItem } from "@/lib/types";
import { useCoursesStore } from "@/lib/store";
import { Trash2, Pencil, Check } from "lucide-react";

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

const INPUT =
  "border-[3px] border-foreground bg-background px-2 py-1.5 text-sm font-bold text-foreground outline-none focus:border-primary focus:shadow-[4px_4px_0_0_var(--primary)]";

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
    <tr className="group border-b border-border last:border-0 hover:bg-muted/10 transition-colors">
      {standalone ? (
        <td className="py-4 pl-4 pr-2 align-middle">
          {isEditing ? (
            <select
              value={item.kind}
              onChange={(e) => update({ kind: e.target.value as GradeItem["kind"] })}
              className={`${INPUT} w-full min-w-[8rem] uppercase`}
            >
              <option value="assignment">Assignment</option>
              <option value="test">Test</option>
              <option value="other">Other</option>
            </select>
          ) : (
            <span className="text-foreground font-black uppercase tracking-wider">{KIND_LABEL[item.kind]}</span>
          )}
        </td>
      ) : null}
      <td className={`py-4 px-2 align-middle ${standalone ? "" : "pl-4"}`}>
        {isEditing ? (
          <input
            value={item.name}
            onChange={(e) => update({ name: e.target.value })}
            placeholder="Name"
            className={`${INPUT} w-full min-w-[8rem]`}
          />
        ) : (
          <span className={item.name ? "text-foreground font-bold" : "text-muted-foreground italic font-bold"}>
            {item.name || "Unnamed item"}
          </span>
        )}
      </td>
      <td className="py-4 px-2 align-middle">
        {isEditing ? (
          <div className="flex items-center gap-1">
            <input
              type="number"
              min={0}
              step="any"
              value={item.score ?? ""}
              onChange={(e) => update({ score: num(e.target.value) })}
              placeholder={item.possible === null ? "%" : "Score"}
              aria-label="Score"
              className={`${INPUT} w-20 tabular-nums`}
            />
            <span className="text-muted-foreground">/</span>
            <input
              type="number"
              min={0}
              step="any"
              value={item.possible ?? ""}
              onChange={(e) => update({ possible: num(e.target.value) })}
              placeholder="100"
              aria-label="Out of"
              title="Points possible (leave blank to enter a percentage)"
              className={`${INPUT} w-20 tabular-nums`}
            />
          </div>
        ) : (
          <span className={`tabular-nums font-bold ${dropped ? "text-muted-foreground line-through" : "text-foreground"}`}>
            {scoreLabel(item)}
          </span>
        )}
        {dropped && !isEditing ? (
          <span className="ml-2 text-xs font-black uppercase text-muted-foreground">Dropped</span>
        ) : null}
      </td>
      {standalone ? (
        <td className="py-4 px-2 align-middle">
          {isEditing ? (
            <input
              type="number"
              min={0}
              max={100}
              step="any"
              value={item.weight}
              onChange={(e) => update({ weight: Number(e.target.value) })}
              placeholder="Weight"
              aria-label="Weight"
              className={`${INPUT} w-full max-w-[6rem] tabular-nums`}
            />
          ) : (
            <span className="tabular-nums text-foreground font-bold">{item.weight.toFixed(2)}%</span>
          )}
        </td>
      ) : null}
      <td className="py-4 px-2 align-middle">
        {isEditing ? (
          <input
            type="date"
            value={item.dueDate ?? ""}
            onChange={(e) => update({ dueDate: e.target.value || null })}
            aria-label="Due date"
            className={`${INPUT} w-full max-w-[10rem]`}
          />
        ) : (
          <span className="tabular-nums text-foreground font-bold">{dueLabel(item.dueDate)}</span>
        )}
      </td>
      <td className="py-4 pl-2 pr-4 align-middle text-right">
        {/* Hidden until hover on desktop; always shown on touch screens, where hover doesn't exist. */}
        <div className="flex justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity focus-within:opacity-100 [@media(hover:none)]:opacity-100">
          <button
            type="button"
            onClick={() => setIsEditing(!isEditing)}
            className="border-[3px] border-transparent p-2 text-foreground transition-all hover:-translate-y-1 hover:-translate-x-1 hover:border-foreground hover:bg-accent hover:shadow-[4px_4px_0_0_var(--foreground)]"
            title={isEditing ? "Save changes" : "Edit item"}
            aria-label={isEditing ? "Done editing" : `Edit ${item.name || "item"}`}
          >
            {isEditing ? <Check className="h-4 w-4 text-foreground font-black" /> : <Pencil className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => {
              const hasData = item.name.trim() !== "" || item.score !== null;
              if (hasData && !window.confirm(`Delete ${item.name || "this item"}?`)) return;
              removeGradeItem(courseId, item.id);
            }}
            className="border-[3px] border-transparent p-2 text-foreground transition-all hover:-translate-y-1 hover:-translate-x-1 hover:border-foreground hover:bg-destructive hover:text-destructive-foreground hover:shadow-[4px_4px_0_0_var(--foreground)]"
            title="Remove item"
            aria-label={`Delete ${item.name || "item"}`}
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </td>
    </tr>
  );
}
