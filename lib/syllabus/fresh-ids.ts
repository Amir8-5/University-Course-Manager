import type { CourseImport } from "./to-course";

/**
 * Give every category, item and scheme in a `CourseImport` a fresh UUID and
 * remap all internal references (`categoryId`, `finalCategoryId`, scheme `weights` keys).
 *
 * Needed whenever copying a snapshot from the shared library, because
 * `grade_items.id` is a global primary key in Postgres.
 */
export function withFreshIds(imp: CourseImport, newId: () => string = () => crypto.randomUUID()): CourseImport {
  const idMap = new Map<string, string>();
  const mapId = (oldId: string): string => {
    const existing = idMap.get(oldId);
    if (existing) return existing;
    const fresh = newId();
    idMap.set(oldId, fresh);
    return fresh;
  };

  const categories = imp.categories.map((cat) => ({
    ...cat,
    id: mapId(cat.id),
    ...(cat.rankWeights ? { rankWeights: [...cat.rankWeights] } : {}),
  }));

  const items = imp.items.map((item) => ({
    ...item,
    id: mapId(item.id),
    categoryId: item.categoryId !== null ? mapId(item.categoryId) : null,
  }));

  const schemes = imp.schemes.map((scheme) => {
    const weights: Record<string, number> = {};
    for (const [oldKey, weight] of Object.entries(scheme.weights)) {
      weights[mapId(oldKey)] = weight;
    }
    return {
      ...scheme,
      id: newId(),
      weights,
    };
  });

  const finalCategoryId = imp.finalCategoryId !== null ? mapId(imp.finalCategoryId) : null;
  const finalExamRule = imp.finalExamRule ? { ...imp.finalExamRule } : null;

  return {
    categories,
    items,
    schemes,
    finalCategoryId,
    finalExamRule,
    warnings: [...imp.warnings],
    notes: [...imp.notes],
  };
}
