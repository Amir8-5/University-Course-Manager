export type GpaScaleType =
  | "4.0"
  | "4.0-us"
  | "4.3"
  | "9.0"
  | "10.0"
  | "12.0"
  | "100";

export type GradeRow = {
  letter: string;
  minPercent: number;
  gpaPoints: number;
};

/** Credits and GPA (or average % on the 100% scale) from earlier terms. */
export type PriorRecord = {
  credits: number;
  gpa: number;
};

export type GpaScaleConfig = {
  scaleType: GpaScaleType;
  grades: GradeRow[];
  priorRecord?: PriorRecord | null;
};

export type GpaScalePreset = {
  id: GpaScaleType;
  label: string;
  shortLabel: string;
  description: string;
  maxGpa: number;
  isPercentage?: boolean;
  grades: GradeRow[];
};

/** Canadian 4.0 scale (e.g. UofT, Waterloo, UBC, McGill) — default */
export const DEFAULT_4_SCALE: GradeRow[] = [
  { letter: "A+", minPercent: 90, gpaPoints: 4.0 },
  { letter: "A",  minPercent: 85, gpaPoints: 4.0 },
  { letter: "A-", minPercent: 80, gpaPoints: 3.7 },
  { letter: "B+", minPercent: 77, gpaPoints: 3.3 },
  { letter: "B",  minPercent: 73, gpaPoints: 3.0 },
  { letter: "B-", minPercent: 70, gpaPoints: 2.7 },
  { letter: "C+", minPercent: 67, gpaPoints: 2.3 },
  { letter: "C",  minPercent: 63, gpaPoints: 2.0 },
  { letter: "C-", minPercent: 60, gpaPoints: 1.7 },
  { letter: "D+", minPercent: 57, gpaPoints: 1.3 },
  { letter: "D",  minPercent: 53, gpaPoints: 1.0 },
  { letter: "D-", minPercent: 50, gpaPoints: 0.7 },
  { letter: "F",  minPercent: 0,  gpaPoints: 0.0 },
];

/** US 4.0 scale (no A+) */
export const DEFAULT_4_US_SCALE: GradeRow[] = [
  { letter: "A",  minPercent: 93, gpaPoints: 4.0 },
  { letter: "A-", minPercent: 90, gpaPoints: 3.7 },
  { letter: "B+", minPercent: 87, gpaPoints: 3.3 },
  { letter: "B",  minPercent: 83, gpaPoints: 3.0 },
  { letter: "B-", minPercent: 80, gpaPoints: 2.7 },
  { letter: "C+", minPercent: 77, gpaPoints: 2.3 },
  { letter: "C",  minPercent: 73, gpaPoints: 2.0 },
  { letter: "C-", minPercent: 70, gpaPoints: 1.7 },
  { letter: "D+", minPercent: 67, gpaPoints: 1.3 },
  { letter: "D",  minPercent: 63, gpaPoints: 1.0 },
  { letter: "D-", minPercent: 60, gpaPoints: 0.7 },
  { letter: "F",  minPercent: 0,  gpaPoints: 0.0 },
];

/** 4.3 scale (e.g. SFU, Dalhousie, Concordia) */
export const DEFAULT_4_3_SCALE: GradeRow[] = [
  { letter: "A+", minPercent: 90, gpaPoints: 4.3 },
  { letter: "A",  minPercent: 85, gpaPoints: 4.0 },
  { letter: "A-", minPercent: 80, gpaPoints: 3.7 },
  { letter: "B+", minPercent: 77, gpaPoints: 3.3 },
  { letter: "B",  minPercent: 73, gpaPoints: 3.0 },
  { letter: "B-", minPercent: 70, gpaPoints: 2.7 },
  { letter: "C+", minPercent: 67, gpaPoints: 2.3 },
  { letter: "C",  minPercent: 63, gpaPoints: 2.0 },
  { letter: "C-", minPercent: 60, gpaPoints: 1.7 },
  { letter: "D+", minPercent: 57, gpaPoints: 1.3 },
  { letter: "D",  minPercent: 53, gpaPoints: 1.0 },
  { letter: "D-", minPercent: 50, gpaPoints: 0.7 },
  { letter: "F",  minPercent: 0,  gpaPoints: 0.0 },
];

/** Ontario-style 9-point scale (e.g. York) */
export const DEFAULT_9_SCALE: GradeRow[] = [
  { letter: "A+", minPercent: 90, gpaPoints: 9.0 },
  { letter: "A",  minPercent: 85, gpaPoints: 8.0 },
  { letter: "A-", minPercent: 80, gpaPoints: 7.0 },
  { letter: "B+", minPercent: 77, gpaPoints: 6.0 },
  { letter: "B",  minPercent: 73, gpaPoints: 5.0 },
  { letter: "B-", minPercent: 70, gpaPoints: 4.0 },
  { letter: "C+", minPercent: 67, gpaPoints: 3.0 },
  { letter: "C",  minPercent: 63, gpaPoints: 2.0 },
  { letter: "C-", minPercent: 60, gpaPoints: 1.0 },
  { letter: "D+", minPercent: 57, gpaPoints: 0.7 },
  { letter: "D",  minPercent: 53, gpaPoints: 0.3 },
  { letter: "D-", minPercent: 50, gpaPoints: 0.1 },
  { letter: "F",  minPercent: 0,  gpaPoints: 0.0 },
];

/** 10-point scale (e.g. uOttawa) */
export const DEFAULT_10_SCALE: GradeRow[] = [
  { letter: "A+", minPercent: 90, gpaPoints: 10 },
  { letter: "A",  minPercent: 85, gpaPoints: 9 },
  { letter: "A-", minPercent: 80, gpaPoints: 8 },
  { letter: "B+", minPercent: 75, gpaPoints: 7 },
  { letter: "B",  minPercent: 70, gpaPoints: 6 },
  { letter: "C+", minPercent: 65, gpaPoints: 5 },
  { letter: "C",  minPercent: 60, gpaPoints: 4 },
  { letter: "D+", minPercent: 55, gpaPoints: 3 },
  { letter: "D",  minPercent: 50, gpaPoints: 2 },
  { letter: "E",  minPercent: 40, gpaPoints: 1 },
  { letter: "F",  minPercent: 0,  gpaPoints: 0 },
];

/** 12-point scale (e.g. McMaster) */
export const DEFAULT_12_SCALE: GradeRow[] = [
  { letter: "A+", minPercent: 90, gpaPoints: 12 },
  { letter: "A",  minPercent: 85, gpaPoints: 11 },
  { letter: "A-", minPercent: 80, gpaPoints: 10 },
  { letter: "B+", minPercent: 77, gpaPoints: 9 },
  { letter: "B",  minPercent: 73, gpaPoints: 8 },
  { letter: "B-", minPercent: 70, gpaPoints: 7 },
  { letter: "C+", minPercent: 67, gpaPoints: 6 },
  { letter: "C",  minPercent: 63, gpaPoints: 5 },
  { letter: "C-", minPercent: 60, gpaPoints: 4 },
  { letter: "D+", minPercent: 57, gpaPoints: 3 },
  { letter: "D",  minPercent: 53, gpaPoints: 2 },
  { letter: "D-", minPercent: 50, gpaPoints: 1 },
  { letter: "F",  minPercent: 0,  gpaPoints: 0 },
];

/** Percentage scale (uses weighted average percent directly as GPA) */
export const DEFAULT_100_SCALE: GradeRow[] = [
  { letter: "A+", minPercent: 90, gpaPoints: 90 },
  { letter: "A",  minPercent: 85, gpaPoints: 85 },
  { letter: "A-", minPercent: 80, gpaPoints: 80 },
  { letter: "B+", minPercent: 77, gpaPoints: 77 },
  { letter: "B",  minPercent: 73, gpaPoints: 73 },
  { letter: "B-", minPercent: 70, gpaPoints: 70 },
  { letter: "C+", minPercent: 67, gpaPoints: 67 },
  { letter: "C",  minPercent: 63, gpaPoints: 63 },
  { letter: "C-", minPercent: 60, gpaPoints: 60 },
  { letter: "D+", minPercent: 57, gpaPoints: 57 },
  { letter: "D",  minPercent: 53, gpaPoints: 53 },
  { letter: "D-", minPercent: 50, gpaPoints: 50 },
  { letter: "F",  minPercent: 0,  gpaPoints: 0 },
];

export const GPA_SCALE_PRESETS: GpaScalePreset[] = [
  {
    id: "4.0",
    label: "4.0 Scale (Canadian)",
    shortLabel: "4.0",
    description: "A+ and A = 4.0 (UofT, Waterloo, UBC, McGill)",
    maxGpa: 4.0,
    grades: DEFAULT_4_SCALE,
  },
  {
    id: "4.0-us",
    label: "4.0 Scale (US)",
    shortLabel: "4.0 US",
    description: "A = 93%+ = 4.0, no A+",
    maxGpa: 4.0,
    grades: DEFAULT_4_US_SCALE,
  },
  {
    id: "4.3",
    label: "4.3 Scale",
    shortLabel: "4.3",
    description: "A+ = 4.3 (SFU, Dalhousie, Concordia)",
    maxGpa: 4.3,
    grades: DEFAULT_4_3_SCALE,
  },
  {
    id: "9.0",
    label: "9.0 Scale",
    shortLabel: "9.0",
    description: "Ontario 9-point scale (e.g. York)",
    maxGpa: 9.0,
    grades: DEFAULT_9_SCALE,
  },
  {
    id: "10.0",
    label: "10.0 Scale",
    shortLabel: "10.0",
    description: "10-point scale (e.g. uOttawa)",
    maxGpa: 10.0,
    grades: DEFAULT_10_SCALE,
  },
  {
    id: "12.0",
    label: "12.0 Scale",
    shortLabel: "12.0",
    description: "12-point scale (e.g. McMaster)",
    maxGpa: 12.0,
    grades: DEFAULT_12_SCALE,
  },
  {
    id: "100",
    label: "Percentage (100%)",
    shortLabel: "100%",
    description: "Weighted average percentage directly",
    maxGpa: 100,
    isPercentage: true,
    grades: DEFAULT_100_SCALE,
  },
];

export const MAX_GPA: Record<GpaScaleType, number> = {
  "4.0": 4.0,
  "4.0-us": 4.0,
  "4.3": 4.3,
  "9.0": 9.0,
  "10.0": 10.0,
  "12.0": 12.0,
  "100": 100,
};

export function isPercentageScale(type: GpaScaleType): boolean {
  return type === "100";
}

export function defaultsForScaleType(type: GpaScaleType): GradeRow[] {
  const preset = GPA_SCALE_PRESETS.find((p) => p.id === type) ?? GPA_SCALE_PRESETS[0];
  return preset.grades.map((r) => ({ ...r }));
}

export function maxGpaForScale(type: GpaScaleType, grades?: GradeRow[]): number {
  if (isPercentageScale(type)) return 100;
  const presetMax = MAX_GPA[type];
  if (!grades || grades.length === 0) return presetMax;
  return Math.max(presetMax, ...grades.map((g) => g.gpaPoints));
}

/**
 * The row a percentage falls in, or undefined below the lowest one.
 *
 * Takes the highest cutoff that's met, whatever order the rows are in: a user editing
 * cutoffs can leave them out of order. The slack is for sums like 79.99999999999999.
 */
function rowForPercent(percent: number, grades: GradeRow[]): GradeRow | undefined {
  let best: GradeRow | undefined;
  for (const g of grades) {
    if (percent + 1e-9 >= g.minPercent && (!best || g.minPercent > best.minPercent)) best = g;
  }
  return best;
}

/** Look up GPA points from a percentage using a custom grades table. */
export function percentToGpaPointsFromScale(
  percent: number,
  grades: GradeRow[],
): number {
  return rowForPercent(percent, grades)?.gpaPoints ?? 0;
}

/** Look up letter grade from a percentage using a custom grades table. */
export function percentToLetterFromScale(
  percent: number,
  grades: GradeRow[],
): string {
  return rowForPercent(percent, grades)?.letter ?? "F";
}
