import type {
  Assessment,
  Category,
  CategoryResult,
  CourseResult,
  FinalExamStatus,
  GradingCourse,
  GradingScheme,
  SchemeResult,
} from "./types";

const DEFAULT_SCHEME: GradingScheme = { id: "default", name: "Default", weights: {} };

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

/** Score as a percentage (0–100), or null if ungraded. `possible` defaults to 100. */
export function assessmentPercent(a: Assessment): number | null {
  if (a.earned === null || a.earned === undefined || !Number.isFinite(a.earned)) return null;
  const possible = a.possible ?? 100;
  if (!(possible > 0)) return null;
  return (a.earned / possible) * 100;
}

/** A category's default weight: its rank weights' total if it has them, else `weight`. */
export function defaultCategoryWeight(category: Category): number {
  return category.rankWeights?.length ? sum(category.rankWeights) : category.weight;
}

function categoryWeightIn(category: Category, scheme: GradingScheme): number {
  return scheme.weights[category.id] ?? defaultCategoryWeight(category);
}

/**
 * Grades one category under a given weight.
 *
 * Drops apply only once more items are graded than will be kept, and the
 * lowest scores go first (ties keep list order). Until every kept item is
 * graded, the category contributes `weight * counted / kept` of graded weight,
 * so the course grade always reflects graded work only.
 */
export function gradeCategory(
  category: Category,
  assessments: Assessment[],
  weight: number,
): CategoryResult {
  const items = assessments.filter((a) => a.categoryId === category.id);
  const itemCount = Math.max(items.length, category.expectedCount ?? 0);
  const keptCount = Math.max(0, itemCount - (category.dropLowest ?? 0));

  const entered = items
    .map((a) => ({ a, pct: assessmentPercent(a) }))
    .filter((x): x is { a: Assessment; pct: number } => x.pct !== null);
  // Highest first. Array#sort is stable, so ties keep list order.
  const ranked = [...entered].sort((x, y) => y.pct - x.pct);
  const countedCount = Math.min(entered.length, keptCount);
  const counted = ranked.slice(0, countedCount);
  const dropped = ranked.slice(countedCount);

  let average: number | null = null;
  let weightGraded = 0;
  let pointsEarned = 0;

  if (counted.length > 0) {
    if (category.rankWeights?.length) {
      // Scale rank weights to this scheme's category weight, then pair best score with biggest weight.
      const total = sum(category.rankWeights);
      const scale = total > 0 ? weight / total : 0;
      const byRank = category.rankWeights.map((w) => w * scale);
      weightGraded = sum(byRank.slice(0, countedCount));
      pointsEarned = sum(counted.map((c, i) => (c.pct * (byRank[i] ?? 0)) / 100));
      average =
        weightGraded > 0
          ? (pointsEarned / weightGraded) * 100
          : sum(counted.map((c) => c.pct)) / counted.length;
    } else {
      if (category.aggregation === "points") {
        const earned = sum(counted.map((c) => c.a.earned as number));
        const possible = sum(counted.map((c) => c.a.possible ?? 100));
        average = (earned / possible) * 100;
      } else {
        average = sum(counted.map((c) => c.pct)) / counted.length;
      }
      weightGraded = keptCount > 0 ? (weight * countedCount) / keptCount : 0;
      pointsEarned = (average * weightGraded) / 100;
    }
  }

  return {
    categoryId: category.id,
    weight,
    itemCount,
    keptCount,
    enteredCount: entered.length,
    countedIds: counted.map((c) => c.a.id),
    droppedIds: dropped.map((c) => c.a.id),
    average,
    weightGraded,
    pointsEarned,
  };
}

export function gradeScheme(course: GradingCourse, scheme: GradingScheme): SchemeResult {
  const categories = course.categories.map((c) =>
    gradeCategory(c, course.assessments, categoryWeightIn(c, scheme)),
  );
  const weightGraded = sum(categories.map((c) => c.weightGraded));
  const pointsEarned = sum(categories.map((c) => c.pointsEarned));
  const bonus = course.bonusPoints ?? 0;

  return {
    schemeId: scheme.id,
    name: scheme.name,
    totalWeight: sum(categories.map((c) => c.weight)),
    weightGraded,
    pointsEarned,
    grade: weightGraded > 0 ? ((pointsEarned + bonus) / weightGraded) * 100 : null,
    categories,
  };
}

/**
 * Adds placeholder rows for items expected but not listed yet, and a single
 * row for any category with no items, so every remaining share of the grade
 * shows up as ungraded work.
 */
export function withPlaceholders(course: GradingCourse): GradingCourse {
  const extra: Assessment[] = [];
  for (const c of course.categories) {
    const listed = course.assessments.filter((a) => a.categoryId === c.id).length;
    const expected = c.expectedCount ?? (listed === 0 ? 1 : 0);
    for (let i = listed; i < expected; i++) {
      extra.push({ id: `${c.id}:placeholder:${i}`, categoryId: c.id, name: `${c.name} ${i + 1}`, earned: null });
    }
  }
  return extra.length ? { ...course, assessments: [...course.assessments, ...extra] } : course;
}

/** Every listed and expected item has a score. */
export function isFullyGraded(course: GradingCourse): boolean {
  return withPlaceholders(course).assessments.every((a) => assessmentPercent(a) !== null);
}

/**
 * Grades a course on the work graded so far.
 *
 * Course outlines with alternative schemes promise the best of them for the
 * finished course, so once everything is graded the highest grade is used.
 * Until then the first scheme gives the grade: a scheme that puts more weight
 * on ungraded work rests on less of what's graded, so its grade now can look
 * far better than it will end up. The final-exam rule then caps the grade (or
 * marks the course failed) if the final is below its minimum.
 */
export function gradeCourse(course: GradingCourse): CourseResult {
  const schemes = course.schemes?.length ? course.schemes : [DEFAULT_SCHEME];
  const results = schemes.map((s) => gradeScheme(course, s));
  const fullyGraded = isFullyGraded(course);
  const inUse = fullyGraded
    ? results.reduce((b, r) => ((r.grade ?? -Infinity) > (b.grade ?? -Infinity) ? r : b))
    : results[0];

  const finalCategory = course.finalCategoryId
    ? inUse.categories.find((c) => c.categoryId === course.finalCategoryId)
    : undefined;
  const rule = course.finalExamRule;

  let grade = inUse.grade;
  let status: FinalExamStatus = "no_rule";
  let failsCourse = false;

  if (rule && finalCategory) {
    if (finalCategory.enteredCount === 0 || finalCategory.average === null) {
      status = "not_entered";
    } else if (finalCategory.average < rule.minPercent) {
      status = "below_minimum";
      if (rule.capPercent === null) failsCourse = true;
      else if (grade !== null) grade = Math.min(grade, rule.capPercent);
    } else {
      status = "met";
    }
  }

  return {
    grade,
    gradeBeforeRules: inUse.grade,
    scheme: inUse,
    schemes: results,
    fullyGraded,
    weightGraded: inUse.weightGraded,
    weightRemaining: inUse.totalWeight - inUse.weightGraded,
    pointsEarned: inUse.pointsEarned + (course.bonusPoints ?? 0),
    finalExam: {
      status,
      average: finalCategory?.average ?? null,
      weightRemaining: finalCategory ? finalCategory.weight - finalCategory.weightGraded : 0,
    },
    failsCourse,
  };
}
