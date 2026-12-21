"use client";

import { Folder, Plus, Trash2 } from "lucide-react";
import { useCoursesStore } from "@/lib/store";
import { defaultCategoryWeight } from "@/lib/grading/engine";
import type { Category, CategoryResult } from "@/lib/grading/types";
import type { GradeItem } from "@/lib/types";
import { GradeItemRow } from "./GradeItemRow";
import { WinDecorativeControls } from "./WinChrome";
import { WinTitleBar, WinTitleDragGrip } from "./DraggableWindowBoard";
import { WinNumberInput } from "./WinNumberInput";

type Props = {
  courseId: string;
  category: Category;
  items: GradeItem[];
  /** Engine result for this category under the scheme in use. */
  result: CategoryResult | undefined;
};

function summary(r: CategoryResult | undefined): string {
  if (!r || r.enteredCount === 0) return "Nothing graded yet";
  const parts = [`Average ${r.average === null ? "—" : `${r.average.toFixed(2)}%`}`];
  parts.push(`${r.countedIds.length} of ${r.keptCount} counted`);
  if (r.droppedIds.length > 0) parts.push(`${r.droppedIds.length} dropped`);
  parts.push(`${r.pointsEarned.toFixed(2)} of ${r.weightGraded.toFixed(2)} points so far`);
  return parts.join(" · ");
}

export function CategorySection({ courseId, category, items, result }: Props) {
  const updateCategory = useCoursesStore((s) => s.updateCategory);
  const removeCategory = useCoursesStore((s) => s.removeCategory);
  const addGradeItem = useCoursesStore((s) => s.addGradeItem);
  const update = (patch: Partial<Omit<Category, "id">>) => updateCategory(courseId, category.id, patch);
  const dropped = new Set(result?.droppedIds ?? []);
  const label = category.name || "this category";
  const byRank = Boolean(category.rankWeights?.length);
  const totalCatWeight = defaultCategoryWeight(category);

  return (
    <section className="win-window">
      <WinTitleBar>
        <div className="flex items-center gap-2 min-w-0">
          <WinTitleDragGrip />
          <Folder className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate font-mono text-xs sm:text-sm">
            {category.name ? category.name.toUpperCase() : "UNNAMED_CATEGORY"} ({totalCatWeight}%)
          </span>
        </div>
        <WinDecorativeControls />
      </WinTitleBar>

      {/* Category Config Bar */}
      <div className="border-b-2 border-[var(--win-dark)] bg-[var(--win-face-alt)] p-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex-1 min-w-[10rem] text-xs font-black uppercase tracking-wider text-foreground">
            Category
            <input
              value={category.name}
              onChange={(e) => update({ name: e.target.value })}
              placeholder="e.g. Quizzes"
              className="win-input mt-1 block w-full text-base font-black"
            />
          </label>
          <label className="text-xs font-black uppercase tracking-wider text-foreground">
            Weight (%)
            <WinNumberInput
              min={0}
              max={100}
              step="any"
              buttonStep={1}
              value={totalCatWeight}
              onValueChange={(v) => update({ weight: Number(v) })}
              disabled={byRank}
              title={byRank ? "The sum of the weights by rank" : undefined}
              aria-label="Category weight percentage"
              className="mt-1 flex w-28"
            />
          </label>
          <label
            className="text-xs font-black uppercase tracking-wider text-foreground"
            title="Different weights by rank, best score first. For example 20, 10: the better test is worth 20%, the other 10%."
          >
            Weights by rank
            <input
              key={category.rankWeights?.join(",") ?? ""}
              defaultValue={category.rankWeights?.join(", ") ?? ""}
              onBlur={(e) => {
                const weights = e.target.value
                  .split(/[,\s]+/)
                  .filter(Boolean)
                  .map(Number)
                  .filter(Number.isFinite);
                update({ rankWeights: weights.length > 0 ? weights : undefined });
              }}
              placeholder="e.g. 20, 10"
              className="win-input mt-1 block w-32 font-mono tabular-nums"
            />
          </label>
          <label className="text-xs font-black uppercase tracking-wider text-foreground">
            Drop lowest
            <WinNumberInput
              min={0}
              step={1}
              value={category.dropLowest ?? 0}
              onValueChange={(v) => update({ dropLowest: Number(v) || undefined })}
              aria-label="Drop lowest count"
              className="mt-1 flex w-24"
            />
          </label>
          <label
            className="text-xs font-black uppercase tracking-wider text-foreground"
            title="How many items this category will have, if they aren't all listed yet"
          >
            Total items
            <WinNumberInput
              min={0}
              step={1}
              value={category.expectedCount ?? ""}
              onValueChange={(v) => update({ expectedCount: v === "" ? undefined : Number(v) })}
              placeholder={String(items.length)}
              aria-label="Total expected items"
              className="mt-1 flex w-24"
            />
          </label>
          <button
            type="button"
            onClick={() => {
              const what = items.length > 0 ? `${label} and its ${items.length} item${items.length === 1 ? "" : "s"}` : label;
              if (window.confirm(`Delete ${what}?`)) removeCategory(courseId, category.id);
            }}
            className="win-btn win-btn-danger win-btn-icon"
            title="Delete category"
            aria-label={`Delete ${label}`}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Items Table */}
      <div className="p-4">
        <div className="win-well overflow-x-auto">
          <table className="win-table w-full min-w-[30rem] border-collapse text-sm">
            <thead>
              <tr className="border-b-2 border-[var(--win-dark)] bg-[var(--win-face-alt)] text-left text-xs font-black uppercase tracking-wider text-foreground">
                <th className="px-3 py-2.5 pl-4">Name</th>
                <th className="px-3 py-2.5">Score</th>
                <th className="px-3 py-2.5">Due</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="text-foreground">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-muted-foreground">
                    No items yet.
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <GradeItemRow
                    key={item.id}
                    courseId={courseId}
                    item={item}
                    standalone={false}
                    dropped={dropped.has(item.id)}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Category Status Bar */}
      <div className="win-statusbar">
        <p className="win-status-pane text-foreground font-semibold">{summary(result)}</p>
        <button
          type="button"
          onClick={() => addGradeItem(courseId, "assignment", category.id)}
          className="win-btn"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add item
        </button>
      </div>
    </section>
  );
}
