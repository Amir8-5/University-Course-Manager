import { defaultCategoryWeight } from "@/lib/grading/engine";
import type { Category } from "@/lib/grading/types";
import type { CourseImport } from "@/lib/syllabus/to-course";
import type { GradeItem, GradeItemKind } from "@/lib/types";

const KIND_LABEL: Record<GradeItemKind, string> = {
  assignment: "Assignment",
  test: "Test",
  other: "Other",
};

const pct = (n: number) => `${Number(n.toFixed(2))}%`;

type Row = { id: string; name: string; kind: string; weight: number; details: string };

function categoryDetails(category: Category, items: GradeItem[]): string {
  const count = category.expectedCount ?? items.length;
  const parts: string[] = [];
  if (category.expectedCount === undefined && items.length === 0) {
    parts.push("number of items not given");
    if (category.dropLowest) parts.push(`lowest ${category.dropLowest} dropped`);
  } else if (category.dropLowest) parts.push(`best ${count - category.dropLowest} of ${count} count`);
  else parts.push(`${count} item${count === 1 ? "" : "s"}`);
  if (category.rankWeights) parts.push(`by rank: ${category.rankWeights.map(pct).join(", ")}`);
  const dated = items.filter((i) => i.dueDate).length;
  if (dated > 0) parts.push(`${dated} due date${dated === 1 ? "" : "s"}`);
  return parts.join(" · ");
}

function rows(preview: CourseImport): Row[] {
  const categories = preview.categories.map((c) => {
    const items = preview.items.filter((i) => i.categoryId === c.id);
    return {
      id: c.id,
      name: c.name,
      kind: items[0] ? KIND_LABEL[items[0].kind] : "—",
      weight: defaultCategoryWeight(c),
      details: categoryDetails(c, items),
    };
  });
  const standalone = preview.items
    .filter((i) => i.categoryId === null)
    .map((i) => ({
      id: i.id,
      name: i.name,
      kind: KIND_LABEL[i.kind],
      weight: i.weight,
      details: i.dueDate ? `due ${i.dueDate}` : "",
    }));
  return [...categories, ...standalone];
}

/** What a syllabus import will add to a course: its components, rules and anything to check. */
export function SyllabusImportPreview({ preview, truncated }: { preview: CourseImport; truncated: boolean }) {
  const table = rows(preview);
  const nameOf = new Map(table.map((r) => [r.id, r.name]));
  const total = table.reduce((s, r) => s + r.weight, 0);
  const finalName = preview.finalCategoryId ? nameOf.get(preview.finalCategoryId) : undefined;
  const rule = preview.finalExamRule;

  return (
    <div className="space-y-4">
      <h3 className="text-xs font-black uppercase tracking-wider text-foreground">Preview</h3>

      {truncated ? (
        <p className="text-sm text-muted-foreground">
          This syllabus is long, so only the parts about grading were read.
        </p>
      ) : null}

      {preview.warnings.length > 0 ? (
        <div className="win-pill-warn p-3 text-sm font-semibold">
          <p className="font-black">Check before importing</p>
          <ul className="mt-1 list-inside list-disc">
            {preview.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="win-well overflow-x-auto">
        <table className="win-table w-full border-collapse text-sm">
          <thead>
            <tr className="border-b-2 border-[var(--win-dark)] bg-[var(--win-face-alt)] text-left text-xs font-black uppercase text-foreground">
              <th className="px-3 py-2">Name</th>
              <th className="px-3 py-2">Type</th>
              <th className="px-3 py-2">Weight</th>
              <th className="px-3 py-2">Details</th>
            </tr>
          </thead>
          <tbody>
            {table.map((r) => (
              <tr key={r.id} className="border-b border-[var(--win-shadow)] last:border-0">
                <td className="px-3 py-2 font-bold text-foreground">{r.name}</td>
                <td className="px-3 py-2 font-mono text-xs uppercase text-foreground">{r.kind}</td>
                <td className="px-3 py-2 font-mono font-bold tabular-nums text-foreground">{pct(r.weight)}</td>
                <td className="px-3 py-2 text-muted-foreground">{r.details}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-[var(--win-dark)] font-black">
              <td className="px-3 py-2 text-foreground" colSpan={2}>
                Total
              </td>
              <td className="px-3 py-2 font-mono tabular-nums text-foreground">{pct(total)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>

      {finalName ? (
        <p className="text-sm text-foreground">
          <span className="font-medium">Final-exam rule:</span>{" "}
          {rule === null
            ? `none. ${finalName} counts as the final exam.`
            : rule.capPercent === null
              ? `you need at least ${pct(rule.minPercent)} on ${finalName} to pass the course.`
              : `below ${pct(rule.minPercent)} on ${finalName}, the course grade is capped at ${pct(rule.capPercent)}.`}
        </p>
      ) : null}

      {preview.schemes.length > 0 ? (
        <div className="text-sm text-foreground">
          <p className="font-medium">Once everything is graded, the best of these weightings counts:</p>
          <ul className="mt-1 list-inside list-disc">
            <li>The weights above</li>
            {preview.schemes.map((s) => (
              <li key={s.id}>
                {s.name}:{" "}
                {Object.entries(s.weights)
                  .map(([id, w]) => `${nameOf.get(id) ?? "?"} ${pct(w)}`)
                  .join(", ")}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {preview.notes.length > 0 ? (
        <div className="text-sm text-muted-foreground">
          <p className="font-medium">From the syllabus, not imported</p>
          <ul className="mt-1 list-inside list-disc">
            {preview.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
