import { z } from "zod";

/**
 * What the model returns for a syllabus: the grading scheme as the syllabus
 * describes it, by name, before it becomes categories and items.
 *
 * Every field is required (nullable where it may be absent) so the schema
 * works with strict structured outputs. Ranges are checked afterwards, in
 * `toCourseImport`, rather than here: a weight of 101 is a fixable mistake,
 * not a reason to throw the whole answer away.
 */

export const ComponentSchema = z.object({
  name: z.string().describe('Name as the syllabus gives it, e.g. "Quizzes" or "Final exam"'),
  kind: z.enum(["assignment", "test", "other"]),
  weight: z.number().describe("Share of the course grade for the whole component, 0-100"),
  count: z
    .number()
    .nullable()
    .describe("Number of items, dropped ones included; 1 for a single deliverable; null if the syllabus never says"),
  dropLowest: z.number().describe("How many of the lowest scores don't count; 0 if none"),
  weightsByRank: z
    .array(z.number())
    .nullable()
    .describe("Weights by rank, best score first, when items aren't weighted equally, e.g. [20, 10]; else null"),
  items: z
    .array(
      z.object({
        name: z.string(),
        dueDate: z.string().nullable().describe("YYYY-MM-DD, or null"),
      }),
    )
    .describe("Items the syllabus names or dates individually; empty if none"),
});

export const ExtractionSchema = z.object({
  components: z.array(ComponentSchema),
  finalExam: z
    .object({
      component: z.string().describe("Name of the final exam component, exactly as in components"),
      minimumPercent: z.number().nullable().describe("Minimum score needed on the final, 0-100, if any"),
      belowMinimum: z.enum(["fail", "cap"]).nullable().describe("What happens below the minimum"),
      capPercent: z.number().nullable().describe("The course grade cap when belowMinimum is cap"),
    })
    .nullable(),
  alternativeWeightings: z
    .array(
      z.object({
        name: z.string(),
        weights: z.array(z.object({ component: z.string(), weight: z.number() })),
      }),
    )
    .describe("Other weightings where the best one counts; not the main weighting"),
  notes: z.array(z.string()).describe("Grading rules the fields above can't express, e.g. bonus marks"),
});

export type ExtractedComponent = z.infer<typeof ComponentSchema>;
export type Extraction = z.infer<typeof ExtractionSchema>;

/** The schema as JSON Schema, for structured outputs. */
export function extractionJsonSchema(): Record<string, unknown> {
  const schema: Record<string, unknown> = { ...z.toJSONSchema(ExtractionSchema, { target: "draft-7" }) };
  delete schema.$schema;
  return schema;
}
