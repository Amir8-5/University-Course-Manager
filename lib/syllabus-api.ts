import type { GradeItemKind } from "./types";
import type { Extraction } from "./syllabus/schema";

/** A row from the first extractor, which the eval harness still runs for comparison. */
export type SyllabusParseItem = {
  name: string;
  kind: GradeItemKind;
  weightPercent: number;
};

/** What `/api/syllabus/parse` returns. */
export type SyllabusParseResponse = {
  /** The grading scheme read from the syllabus; `toCourseImport` turns it into categories and items. */
  extraction: Extraction;
  /** The syllabus was long, so only its grading parts were read. */
  truncated: boolean;
};
