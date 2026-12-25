import { z } from "zod";
import { emptyGrading } from "./grading/course";
import type { CourseGrading } from "./types";

/**
 * Runtime schemas for everything the client sends to a Server Action.
 * Server Actions are public POST endpoints, so TypeScript types alone are not enough.
 */

export const IdSchema = z.uuid();

const Percent = z.number().min(0).max(100);

export const WorkStatusSchema = z.enum(["todo", "in_progress", "submitted", "graded"]);

export const GradeItemSchema = z.object({
  id: IdSchema,
  kind: z.enum(["assignment", "test", "other"]),
  name: z.string().max(255),
  score: z.number().min(0).max(1000).nullable(),
  weight: Percent,
  categoryId: IdSchema.nullable(),
  possible: z.number().gt(0).max(1000).nullable(),
  dueDate: z.iso.date().nullable(),
  workStatus: WorkStatusSchema.default("todo"),
});

export const StudentTaskSchema = z.object({
  id: IdSchema,
  courseId: IdSchema.nullable().default(null),
  title: z.string().trim().min(1).max(255),
  dueDate: z.iso.date().nullable().default(null),
  status: z.enum(["todo", "in_progress", "done"]).default("todo"),
  priority: z.enum(["low", "medium", "high"]).default("medium"),
  notes: z.string().max(2000).default(""),
});

export const CategorySchema = z.object({
  id: IdSchema,
  name: z.string().max(255),
  weight: Percent,
  dropLowest: z.number().int().min(0).max(500).optional(),
  expectedCount: z.number().int().min(0).max(500).optional(),
  aggregation: z.enum(["equal", "points"]).optional(),
  rankWeights: z.array(Percent).max(50).optional(),
});

export const GradingSchema = z.object({
  categories: z.array(CategorySchema).max(100),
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
  bonusPoints: Percent,
});

export const CourseSchema = z
  .object({
    id: IdSchema,
    title: z.string().max(255),
    code: z.string().max(50),
    creditHours: z.number().min(0).max(100),
    status: z.enum(["completed", "in_progress", "planned"]),
    term: z.string().trim().max(32).nullable().default(null),
    finalPercent: Percent.nullable(),
    passFail: z.boolean(),
    grading: GradingSchema,
    items: z.array(GradeItemSchema).max(500),
  })
  .superRefine((course, ctx) => {
    // Categories, and uncategorized items, are what schemes and the final rule can point at.
    const categoryIds = new Set(course.grading.categories.map((c) => c.id));
    const gradable = new Set([...categoryIds, ...course.items.map((i) => i.id)]);

    course.items.forEach((item, i) => {
      if (item.categoryId !== null && !categoryIds.has(item.categoryId)) {
        ctx.addIssue({ code: "custom", path: ["items", i, "categoryId"], message: "Unknown category" });
      }
    });
    const { finalCategoryId, schemes } = course.grading;
    if (finalCategoryId !== null && !gradable.has(finalCategoryId)) {
      ctx.addIssue({ code: "custom", path: ["grading", "finalCategoryId"], message: "Unknown category" });
    }
    schemes.forEach((scheme, i) => {
      for (const id of Object.keys(scheme.weights)) {
        if (!gradable.has(id)) {
          ctx.addIssue({ code: "custom", path: ["grading", "schemes", i, "weights", id], message: "Unknown category" });
        }
      }
    });
  });

/** Grading as stored; anything missing or malformed reads as "no categories". */
export function parseStoredGrading(raw: unknown): CourseGrading {
  if (raw === null || raw === undefined) return emptyGrading();
  const parsed = GradingSchema.safeParse(raw);
  return parsed.success ? parsed.data : emptyGrading();
}

export const PriorRecordSchema = z.object({
  credits: z.number().min(0).max(1000),
  gpa: z.number().min(0).max(100),
});

export const GpaScaleSchema = z.object({
  scaleType: z.enum(["4.0", "4.0-us", "4.3", "9.0", "10.0", "12.0", "100"]),
  grades: z
    .array(
      z.object({
        letter: z.string().min(1).max(5),
        minPercent: z.number().min(0).max(100),
        gpaPoints: z.number().min(0).max(100),
      }),
    )
    .min(1)
    .max(30),
  priorRecord: PriorRecordSchema.nullable().optional().default(null),
});
