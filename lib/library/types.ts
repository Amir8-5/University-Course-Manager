import type { Course } from "../types";
import type { CourseImport } from "../syllabus/to-course";
import type { UniversityId } from "../universities";
import { parseTerm } from "../terms";

export const SCHEME_TERM_RE = /^(\d{4})-(winter|spring|summer|fall)$/;

export type SchemeSeason = "winter" | "spring" | "summer" | "fall";

export type LibraryStatus = "published" | "withdrawn" | "hidden";

export type LibrarySummary = {
  id: string;
  university: UniversityId;
  courseCode: string;
  codePrefix: string;
  term: string;
  title: string;
  creditHours: number;
  note: string;
  copies: number;
  /** Average 1–5 rating, or null when fewer than 3 ratings exist. */
  rating: number | null;
  ratingCount: number;
  categoryCount: number;
  itemCount: number;
  publishedAt: string;
  updatedAt: string;
};

export type LibraryEntryDetail = LibrarySummary & {
  scheme: CourseImport;
};

export type UserSchemeState = {
  hasCopied: boolean;
  myRating: number | null;
  hasReported: boolean;
};

export type MyPublishedScheme = {
  id: string;
  university: UniversityId;
  courseCode: string;
  term: string;
  title: string;
  note: string;
  status: LibraryStatus;
  sourceCourseId: string | null;
  updatedAt: string;
};

/** Sep–Dec Fall, Jan–Apr Winter, May–Aug Summer (default UofT term slug, e.g. `2026-fall`). */
export function currentSchemeTerm(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = date.getMonth();
  if (month >= 8) return `${year}-fall`;
  if (month <= 3) return `${year}-winter`;
  return `${year}-summer`;
}

/** Display label: `"2026-fall"` → `"Fall 2026"`. */
export function formatSchemeTerm(slug: string): string {
  const match = SCHEME_TERM_RE.exec(slug);
  if (!match) return slug;
  const season = match[2].charAt(0).toUpperCase() + match[2].slice(1);
  return `${season} ${match[1]}`;
}

/** Convert a course's human term label (e.g. `"Fall 2026"`) to a scheme term slug if valid. */
export function courseTermToSchemeTerm(term: string | null | undefined): string | null {
  const parsed = parseTerm(term);
  if (!parsed) return null;
  return `${parsed.year}-${parsed.season.toLowerCase()}`;
}

/** Ordered list of selectable terms around the current date (newest first). */
export function selectableSchemeTerms(date: Date = new Date()): string[] {
  const year = date.getFullYear();
  return [
    `${year + 1}-winter`,
    `${year}-fall`,
    `${year}-summer`,
    `${year}-spring`,
    `${year}-winter`,
    `${year - 1}-fall`,
  ];
}

/**
 * Build a shareable `CourseImport` from a course.
 * NEVER includes scores, bonus points, pass/fail, or personal work status.
 */
export function courseToSharedScheme(course: Pick<Course, "grading" | "items">): CourseImport {
  return {
    categories: course.grading.categories.map((cat) => ({
      id: cat.id,
      name: cat.name,
      weight: cat.weight,
      ...(cat.dropLowest !== undefined ? { dropLowest: cat.dropLowest } : {}),
      ...(cat.expectedCount !== undefined ? { expectedCount: cat.expectedCount } : {}),
      ...(cat.aggregation !== undefined ? { aggregation: cat.aggregation } : {}),
      ...(cat.rankWeights !== undefined ? { rankWeights: [...cat.rankWeights] } : {}),
    })),
    items: course.items.map((item) => ({
      id: item.id,
      kind: item.kind,
      name: item.name,
      score: null,
      weight: item.weight,
      categoryId: item.categoryId,
      possible: item.possible,
      dueDate: item.dueDate,
      workStatus: "todo" as const,
    })),
    schemes: course.grading.schemes.map((s) => ({
      id: s.id,
      name: s.name,
      weights: { ...s.weights },
    })),
    finalCategoryId: course.grading.finalCategoryId,
    finalExamRule: course.grading.finalExamRule ? { ...course.grading.finalExamRule } : null,
    warnings: [],
    notes: [],
  };
}
