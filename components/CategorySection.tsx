"use client";

import { Plus, Trash2 } from "lucide-react";
import { useCoursesStore } from "@/lib/store";
import { defaultCategoryWeight } from "@/lib/grading/engine";
import type { Category, CategoryResult } from "@/lib/grading/types";
import type { GradeItem } from "@/lib/types";
import { GradeItemRow } from "./GradeItemRow";

type Props = {
  courseId: string;
  category: Category;
  items: GradeItem[];
  /** Engine result for this category under the scheme in use. */
  result: CategoryResult | undefined;
};

const INPUT =
  "border-[3px] border-foreground bg-background px-2 py-1.5 text-sm font-bold text-foreground outline-none focus:border-primary focus:shadow-[4px_4px_0_0_var(--primary)]";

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

  return (
    <section className="border-[3px] border-foreground bg-card p-4 shadow-[8px_8px_0_0_var(--foreground)]">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex-1 min-w-[10rem] text-sm font-bold uppercase text-foreground">
          Category
          <input
            value={category.name}
            onChange={(e) => update({ name: e.target.value })}
            placeholder="e.g. Quizzes"
            className={`${INPUT} mt-1 block w-full text-lg font-black`}
          />
        </label>
        <label className="text-sm font-bold uppercase text-foreground">
          Weight (%)
          <input
            type="number"
            min={0}
            max={100}
            step="any"
            value={defaultCategoryWeight(category)}
            onChange={(e) => update({ weight: Number(e.target.value) })}
            disabled={byRank}
            title={byRank ? "The sum of the weights by rank" : undefined}
            className={`${INPUT} mt-1 block w-24 tabular-nums disabled:opacity-60`}
          />
        </label>
        <label
          className="text-sm font-bold uppercase text-foreground"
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
            className={`${INPUT} mt-1 block w-32 tabular-nums`}
          />
        </label>
        <label className="text-sm font-bold uppercase text-foreground">
          Drop lowest
          <input
            type="number"
            min={0}
            step={1}
            value={category.dropLowest ?? 0}
            onChange={(e) => update({ dropLowest: Number(e.target.value) || undefined })}
            className={`${INPUT} mt-1 block w-24 tabular-nums`}
          />
        </label>
        <label
          className="text-sm font-bold uppercase text-foreground"
          title="How many items this category will have, if they aren't all listed yet"
        >
          Total items
          <input
            type="number"
            min={0}
            step={1}
            value={category.expectedCount ?? ""}
            onChange={(e) => update({ expectedCount: e.target.value === "" ? undefined : Number(e.target.value) })}
            placeholder={String(items.length)}
            className={`${INPUT} mt-1 block w-24 tabular-nums`}
          />
        </label>
        <button
          type="button"
          onClick={() => {
            const what = items.length > 0 ? `${label} and its ${items.length} item${items.length === 1 ? "" : "s"}` : label;
            if (window.confirm(`Delete ${what}?`)) removeCategory(courseId, category.id);
          }}
          className="border-[3px] border-transparent p-2 text-foreground transition-all hover:border-foreground hover:bg-destructive hover:text-destructive-foreground"
          title="Delete category"
          aria-label={`Delete ${label}`}
        >
          <Trash2 className="h-5 w-5" />
        </button>
      </div>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[30rem] border-collapse text-base font-bold">
          <thead>
            <tr className="border-b border-border bg-muted/50 text-left text-muted-foreground">
              <th className="px-3 py-2 pl-4 font-medium">Name</th>
              <th className="px-3 py-2 font-medium">Score</th>
              <th className="px-3 py-2 font-medium">Due</th>
              <th className="px-3 py-2 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="text-foreground">
            {items.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-3 py-6 text-center text-muted-foreground">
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

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{summary(result)}</p>
        <button
          type="button"
          onClick={() => addGradeItem(courseId, "assignment", category.id)}
          className="inline-flex items-center gap-1 border-[3px] border-foreground bg-card px-3 py-1.5 text-sm font-black uppercase text-foreground transition-all hover:bg-accent hover:shadow-[4px_4px_0_0_var(--foreground)]"
        >
          <Plus className="h-4 w-4" /> Add item
        </button>
      </div>
    </section>
  );
}
