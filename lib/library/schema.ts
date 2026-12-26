import { z } from "zod";
import { CategorySchema, IdSchema } from "../validation";
import { UNIVERSITY_IDS } from "../universities";
import { COURSE_LIMITS } from "../syllabus/apply";
import { SCHEME_TERM_RE } from "./types";

const Percent = z.number().min(0).max(100);

export const UniversityIdSchema = z.enum(UNIVERSITY_IDS);

export const SchemeTermSchema = z.string().trim().toLowerCase().regex(SCHEME_TERM_RE, "Invalid term");

/** A grade item stripped of any personal score or progress state. */
export const SharedItemSchema = z.object({
  id: IdSchema,
  kind: z.enum(["assignment", "test", "other"]),
  name: z.string().max(255),
  score: z.null().transform(() => null),
  weight: Percent,
  categoryId: IdSchema.nullable(),
  possible: z.number().gt(0).max(1000).nullable(),
  dueDate: z.iso.date().nullable(),
  workStatus: z.literal("todo").default("todo"),
});

export const SharedSchemeSchema = z
  .object({
    categories: z.array(CategorySchema).max(COURSE_LIMITS.categories),
    items: z.array(SharedItemSchema).max(COURSE_LIMITS.items),
    schemes: z
      .array(
        z.object({
          id: IdSchema,
          name: z.string().max(255),
          weights: z.record(IdSchema, Percent),
        }),
      )
      .max(10),
    finalCategoryId: IdSchema.nullable(),
    finalExamRule: z.object({ minPercent: Percent, capPercent: Percent.nullable() }).nullable(),
    warnings: z
      .array(z.string().max(500))
      .max(50)
      .default([])
      .transform(() => [] as string[]),
    notes: z
      .array(z.string().max(500))
      .max(20)
      .default([])
      .transform(() => [] as string[]),
  })
  .superRefine((scheme, ctx) => {
    const categoryIds = new Set(scheme.categories.map((c) => c.id));
    const gradable = new Set([...categoryIds, ...scheme.items.map((i) => i.id)]);
    scheme.items.forEach((item, i) => {
      if (item.categoryId !== null && !categoryIds.has(item.categoryId)) {
        ctx.addIssue({ code: "custom", path: ["items", i, "categoryId"], message: "Unknown category" });
      }
    });
    if (scheme.finalCategoryId !== null && !gradable.has(scheme.finalCategoryId)) {
      ctx.addIssue({ code: "custom", path: ["finalCategoryId"], message: "Unknown category" });
    }
    scheme.schemes.forEach((s, i) => {
      for (const id of Object.keys(s.weights)) {
        if (!gradable.has(id)) {
          ctx.addIssue({ code: "custom", path: ["schemes", i, "weights", id], message: "Unknown category" });
        }
      }
    });
  });

export const PublishSchemeInputSchema = z.object({
  university: UniversityIdSchema,
  courseCode: z.string().trim().min(2).max(50),
  term: SchemeTermSchema,
  title: z.string().trim().min(1).max(255),
  creditHours: z.number().min(0).max(100).default(0.5),
  note: z.string().trim().max(200).default(""),
  sourceCourseId: IdSchema.nullable().default(null),
  scheme: SharedSchemeSchema,
});

export const RateSchemeInputSchema = z.object({
  schemeId: IdSchema,
  stars: z.number().int().min(1).max(5),
});

export const ReportSchemeInputSchema = z.object({
  schemeId: IdSchema,
  reason: z.string().trim().min(3).max(500),
});

export const SearchLibraryParamsSchema = z.object({
  u: UniversityIdSchema.default("uoft"),
  q: z.string().trim().min(2).max(60),
  page: z.coerce.number().int().min(1).max(10).default(1),
});
