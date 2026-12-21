export const TERM_SEASONS = ["Winter", "Spring", "Summer", "Fall"] as const;

export type TermSeason = (typeof TERM_SEASONS)[number];

const TERM_PATTERN = /^(Winter|Spring|Summer|Fall)\s+(\d{4})$/i;

export function formatTerm(season: TermSeason, year: number): string {
  return `${season} ${year}`;
}

export function parseTerm(term: string | null | undefined): { season: TermSeason; year: number } | null {
  if (!term) return null;
  const match = TERM_PATTERN.exec(term.trim());
  if (!match) return null;
  const rawSeason = match[1].toLowerCase();
  const season = TERM_SEASONS.find((s) => s.toLowerCase() === rawSeason);
  if (!season) return null;
  return { season, year: Number(match[2]) };
}

function compareTerms(a: string | null, b: string | null, dir: 1 | -1): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;

  const pa = parseTerm(a);
  const pb = parseTerm(b);
  if (pa && pb) {
    if (pa.year !== pb.year) return (pa.year - pb.year) * dir;
    return (TERM_SEASONS.indexOf(pa.season) - TERM_SEASONS.indexOf(pb.season)) * dir;
  }
  if (pa) return -1;
  if (pb) return 1;
  return a.localeCompare(b);
}

/** Chronological descending: newest first, structured before unknown, null always last. */
export function compareTermsDesc(a: string | null, b: string | null): number {
  return compareTerms(a, b, -1);
}

/** Chronological ascending: oldest first, structured before unknown, null always last. */
export function compareTermsAsc(a: string | null, b: string | null): number {
  return compareTerms(a, b, 1);
}

/** Jan–Apr Winter, May–Jun Spring, Jul–Aug Summer, Sep–Dec Fall. */
export function currentDefaultTerm(date: Date = new Date()): string {
  const month = date.getMonth();
  let season: TermSeason;
  if (month <= 3) season = "Winter";
  else if (month <= 5) season = "Spring";
  else if (month <= 7) season = "Summer";
  else season = "Fall";
  return formatTerm(season, date.getFullYear());
}

/** Deduplicated non-null terms sorted newest first. */
export function uniqueTerms(courses: Array<{ term: string | null }>): string[] {
  const seen = new Set<string>();
  for (const c of courses) {
    if (c.term !== null) seen.add(c.term);
  }
  return [...seen].sort(compareTermsDesc);
}
