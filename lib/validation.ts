import { z } from "zod";

/**
 * Runtime schemas for everything the client sends to a Server Action.
 * Server Actions are public POST endpoints, so TypeScript types alone are not enough.
 */

export const IdSchema = z.uuid();

export const GradeItemSchema = z.object({
  id: IdSchema,
  kind: z.enum(["assignment", "test", "other"]),
  name: z.string().max(255),
  score: z.number().min(0).max(1000).nullable(),
  weight: z.number().min(0).max(100),
});

export const CourseSchema = z.object({
  id: IdSchema,
  title: z.string().max(255),
  code: z.string().max(50),
  creditHours: z.number().min(0).max(100),
  status: z.enum(["completed", "in_progress"]),
  finalPercent: z.number().min(0).max(100).nullable(),
  items: z.array(GradeItemSchema).max(500),
});

export const GpaScaleSchema = z.object({
  scaleType: z.enum(["4.0", "9.0"]),
  grades: z
    .array(
      z.object({
        letter: z.string().min(1).max(5),
        minPercent: z.number().min(0).max(100),
        gpaPoints: z.number().min(0).max(20),
      }),
    )
    .min(1)
    .max(30),
});
