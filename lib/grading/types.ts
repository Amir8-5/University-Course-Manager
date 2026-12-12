/**
 * Grading engine types. Every weight and percentage is on a 0–100 scale.
 *
 * The model follows how course outlines describe grading: categories with a
 * weight (Quizzes 10%), assessments inside them, optional drop-lowest and
 * rank-based weights, alternative schemes where the best one counts, and a
 * minimum final-exam grade.
 */

export type Assessment = {
  id: string;
  categoryId: string;
  name: string;
  /** ISO date (YYYY-MM-DD), if known. */
  dueDate?: string | null;
  /** Points earned; null until graded. */
  earned: number | null;
  /** Points possible. Defaults to 100, so `earned` can be entered as a percentage. */
  possible?: number | null;
};

export type Category = {
  id: string;
  name: string;
  /** Share of the course grade (0–100). With `rankWeights`, their sum is used instead. */
  weight: number;
  /** Lowest N scores that don't count. */
  dropLowest?: number;
  /** Number of items the category will have, even if not all are listed yet. */
  expectedCount?: number;
  /**
   * "equal": every counted item weighs the same (average of percentages).
   * "points": total points earned over total points possible.
   */
  aggregation?: "equal" | "points";
  /** Weights by rank, highest score first: [20, 10] means the better test is worth 20%. */
  rankWeights?: number[];
};

export type GradingScheme = {
  id: string;
  name: string;
  /** Category weights in this scheme. Categories left out keep their default weight. */
  weights: Record<string, number>;
};

export type FinalExamRule = {
  /** Minimum average on the final, 0–100. */
  minPercent: number;
  /** Course grade cap when the final is below the minimum. `null` means the course is failed. */
  capPercent: number | null;
};

export type GradingCourse = {
  categories: Category[];
  assessments: Assessment[];
  /**
   * Alternative weightings. Once everything is graded the course uses whichever
   * gives the highest grade; until then the first one gives the current grade.
   */
  schemes?: GradingScheme[];
  /** The final exam (or final deliverable) category. */
  finalCategoryId?: string | null;
  finalExamRule?: FinalExamRule | null;
  /** Bonus percentage points added to the course grade, e.g. 0.5 per completed survey. */
  bonusPoints?: number;
};

export type CategoryResult = {
  categoryId: string;
  /** This category's weight in the scheme being evaluated. */
  weight: number;
  itemCount: number;
  keptCount: number;
  enteredCount: number;
  countedIds: string[];
  droppedIds: string[];
  /** Average of the counted items (0–100), or null if none are graded. */
  average: number | null;
  weightGraded: number;
  /** Contribution to the course grade, in course percentage points. */
  pointsEarned: number;
};

export type SchemeResult = {
  schemeId: string;
  name: string;
  totalWeight: number;
  weightGraded: number;
  /** Excludes bonus. */
  pointsEarned: number;
  /** Grade on graded work including bonus, before the final-exam rule. */
  grade: number | null;
  categories: CategoryResult[];
};

export type FinalExamStatus = "no_rule" | "not_entered" | "met" | "below_minimum";

export type CourseResult = {
  /** Current grade on graded work, after bonus and the final-exam rule. */
  grade: number | null;
  gradeBeforeRules: number | null;
  /** The scheme in use: the first until everything is graded, then the best. */
  scheme: SchemeResult;
  schemes: SchemeResult[];
  /** Every listed and expected item has a score. */
  fullyGraded: boolean;
  weightGraded: number;
  weightRemaining: number;
  /** Course percentage points earned so far, including bonus. */
  pointsEarned: number;
  finalExam: {
    status: FinalExamStatus;
    average: number | null;
    /** Final weight not yet graded under the scheme in use. */
    weightRemaining: number;
  };
  /** The final is below a minimum that fails the course outright. */
  failsCourse: boolean;
};
