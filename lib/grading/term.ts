import { percentToGpaPointsFromScale, type GradeRow } from "../gpa-scales";

export type TermCourse = {
  credits: number;
  /** Course grade (0–100), or null if nothing is graded yet. */
  grade: number | null;
  /** Credit/no-credit courses are left out of the GPA. */
  passFail?: boolean;
  /** Failed outright (e.g. final below a hard minimum): counts as 0 GPA points. */
  failsCourse?: boolean;
};

/** Credits and GPA from earlier terms, for a cumulative figure. */
export type PriorRecord = { credits: number; gpa: number };

export type TermSummary = {
  credits: number;
  gpa: number | null;
  /** Credit-weighted average percentage. */
  averagePercent: number | null;
  cumulative: { credits: number; gpa: number | null } | null;
};

/** Credit-weighted term GPA, skipping pass/fail and ungraded courses, plus cumulative GPA. */
export function termSummary(courses: TermCourse[], scale: GradeRow[], prior?: PriorRecord): TermSummary {
  const sorted = [...scale].sort((a, b) => b.minPercent - a.minPercent);
  let credits = 0;
  let qualityPoints = 0;
  let weightedPercent = 0;

  for (const c of courses) {
    if (c.passFail || c.grade === null || !(c.credits > 0)) continue;
    const points = c.failsCourse ? 0 : percentToGpaPointsFromScale(c.grade, sorted);
    credits += c.credits;
    qualityPoints += points * c.credits;
    weightedPercent += c.grade * c.credits;
  }

  const cumulativeCredits = (prior?.credits ?? 0) + credits;
  return {
    credits,
    gpa: credits > 0 ? qualityPoints / credits : null,
    averagePercent: credits > 0 ? weightedPercent / credits : null,
    cumulative: prior
      ? {
          credits: cumulativeCredits,
          gpa:
            cumulativeCredits > 0
              ? (prior.gpa * prior.credits + qualityPoints) / cumulativeCredits
              : null,
        }
      : null,
  };
}
