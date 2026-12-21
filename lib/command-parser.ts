import type { Course, GradeItem, TaskPriority } from "./types";
import { toIsoDate } from "./action-hub";

export type ParsedQuickTask = {
  title: string;
  courseId: string | null;
  courseLabel: string | null;
  dueDate: string | null;
  priority: TaskPriority;
};

export type ParsedQuickGrade = {
  courseId: string;
  courseLabel: string;
  itemId: string | null;
  itemName: string;
  score: number;
  possible: number | null;
  isNewItem: boolean;
};

const TASK_PREFIX_RE = /^(?:add|task|todo|t)\s+/i;
const GRADE_PREFIX_RE = /^(?:grade|score|g)\s+/i;

const PRIORITY_HIGH_RE = /(?:^|\s)(?:!high|!hi|p1)(?=\s|$|[.,;:])/i;
const PRIORITY_MED_RE = /(?:^|\s)(?:!medium|!med|p2)(?=\s|$|[.,;:])/i;
const PRIORITY_LOW_RE = /(?:^|\s)(?:!low|p3)(?=\s|$|[.,;:])/i;

const WEEKDAYS: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

const MONTHS: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

const ISO_DATE_RE = /(?:^|\s)(?:(?:due|by|on)\s+)?(\d{4})-(\d{2})-(\d{2})(?=\s|$|[.,;:])/i;
const REL_DAY_RE = /(?:^|\s)(?:(?:due|by|on)\s+)?(today|tod|tomorrow|tom|tmrw)(?=\s|$|[.,;:])/i;
const WEEKDAY_RE =
  /(?:^|\s)(?:(?:due|by|on)\s+)?(?:(next)\s+)?(monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|friday|fri|saturday|sat|sunday|sun)(?=\s|$|[.,;:])/i;
const MONTH_DAY_RE =
  /(?:^|\s)(?:(?:due|by|on)\s+)?(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)\s+(\d{1,2})(?:st|nd|rd|th)?(?=\s|$|[.,;:])/i;

const TRAILING_FRACTION_RE = /\s+(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*$/;
const TRAILING_PERCENT_RE = /\s+(\d+(?:\.\d+)?)\s*%\s*$/;
const TRAILING_NUMBER_RE = /\s+(\d+(?:\.\d+)?)\s*$/;

/** Returns true when input begins with a quick-task prefix (`add `, `task `, `todo `, `t `). */
export function hasTaskPrefix(input: string): boolean {
  return TASK_PREFIX_RE.test(input.trimStart());
}

/** Returns true when input begins with a quick-grade prefix (`grade `, `score `, `g `). */
export function hasGradePrefix(input: string): boolean {
  return GRADE_PREFIX_RE.test(input.trimStart());
}

function normalizeCode(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function coreCourseCode(normalized: string): string {
  const match = normalized.match(/^([A-Z]{2,5}\d{3,4})(?:[HY]\d[FSY]?|[FSY])?$/);
  return match ? match[1] : normalized;
}

function statusRank(status: Course["status"]): number {
  if (status === "in_progress") return 0;
  if (status === "planned") return 1;
  return 2;
}

function formatCourseLabel(course: Course): string {
  return course.code.trim() || course.title;
}

function isValidCalendarDate(year: number, monthIndex: number, day: number): boolean {
  if (monthIndex < 0 || monthIndex > 11 || day < 1 || day > 31) return false;
  const candidate = new Date(year, monthIndex, day);
  return (
    candidate.getFullYear() === year &&
    candidate.getMonth() === monthIndex &&
    candidate.getDate() === day
  );
}

function addDays(base: Date, days: number): Date {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
}

function cleanText(raw: string): string {
  return raw
    .replace(/\s+/g, " ")
    .replace(/^[\s,:\-–—]+|[\s,:\-–—]+$/g, "")
    .trim();
}

function removeMatch(text: string, match: RegExpMatchArray): string {
  const start = match.index ?? 0;
  const end = start + match[0].length;
  return `${text.slice(0, start)} ${text.slice(end)}`;
}

function extractPriority(text: string): { priority: TaskPriority; rest: string } {
  const high = text.match(PRIORITY_HIGH_RE);
  if (high) return { priority: "high", rest: removeMatch(text, high) };

  const med = text.match(PRIORITY_MED_RE);
  if (med) return { priority: "medium", rest: removeMatch(text, med) };

  const low = text.match(PRIORITY_LOW_RE);
  if (low) return { priority: "low", rest: removeMatch(text, low) };

  return { priority: "medium", rest: text };
}

function extractDueDate(text: string, now: Date): { dueDate: string | null; rest: string } {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const iso = text.match(ISO_DATE_RE);
  if (iso) {
    const year = Number(iso[1]);
    const monthIndex = Number(iso[2]) - 1;
    const day = Number(iso[3]);
    if (isValidCalendarDate(year, monthIndex, day)) {
      return {
        dueDate: `${iso[1]}-${iso[2]}-${iso[3]}`,
        rest: removeMatch(text, iso),
      };
    }
  }

  const rel = text.match(REL_DAY_RE);
  if (rel) {
    const token = rel[1].toLowerCase();
    const offset = token === "today" || token === "tod" ? 0 : 1;
    return {
      dueDate: toIsoDate(addDays(today, offset)),
      rest: removeMatch(text, rel),
    };
  }

  const wd = text.match(WEEKDAY_RE);
  if (wd) {
    const hasNext = Boolean(wd[1]);
    const targetDow = WEEKDAYS[wd[2].toLowerCase()];
    let diff = (targetDow - today.getDay() + 7) % 7;
    if (hasNext && diff < 7) diff += 7;
    return {
      dueDate: toIsoDate(addDays(today, diff)),
      rest: removeMatch(text, wd),
    };
  }

  const md = text.match(MONTH_DAY_RE);
  if (md) {
    const monthIndex = MONTHS[md[1].toLowerCase()];
    const day = Number(md[2]);
    let year = today.getFullYear();
    if (isValidCalendarDate(year, monthIndex, day)) {
      let candidate = new Date(year, monthIndex, day);
      if (candidate < today) {
        year += 1;
        if (isValidCalendarDate(year, monthIndex, day)) {
          candidate = new Date(year, monthIndex, day);
        }
      }
      return {
        dueDate: toIsoDate(candidate),
        rest: removeMatch(text, md),
      };
    } else if (monthIndex === 1 && day === 29) {
      // Find the next leap year containing Feb 29.
      for (let offset = 1; offset <= 8; offset += 1) {
        if (isValidCalendarDate(year + offset, 1, 29)) {
          return {
            dueDate: toIsoDate(new Date(year + offset, 1, 29)),
            rest: removeMatch(text, md),
          };
        }
      }
    }
  }

  return { dueDate: null, rest: text };
}

type CourseMatch = {
  course: Course;
  rest: string;
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildCodePatterns(course: Course): string[] {
  const norm = normalizeCode(course.code);
  if (!norm) return [];
  const core = coreCourseCode(norm);
  const candidates = new Set<string>([norm]);
  if (core.length >= 4) candidates.add(core);
  // Longest first so `CSC384H1` is matched completely instead of leaving `H1`.
  return [...candidates].sort((a, b) => b.length - a.length);
}

function matchCourseByCode(text: string, courses: Course[]): CourseMatch | null {
  const sorted = [...courses]
    .filter((c) => normalizeCode(c.code).length > 0)
    .sort((a, b) => {
      const statusDiff = statusRank(a.status) - statusRank(b.status);
      if (statusDiff !== 0) return statusDiff;
      return normalizeCode(b.code).length - normalizeCode(a.code).length;
    });

  // Match exact normalized code first (across all statuses only after preferring in_progress),
  // allowing optional spaces/hyphens between characters like "CSC 384".
  for (const course of sorted) {
    for (const pattern of buildCodePatterns(course)) {
      const flex = pattern.split("").map(escapeRegExp).join("[\\s-]*");
      const re = new RegExp(`(?:^|\\s)${flex}(?=\\s|$|[.,;:])`, "i");
      const match = text.match(re);
      if (match) {
        return { course, rest: removeMatch(text, match) };
      }
    }
  }

  return null;
}

function matchCourseByTitle(text: string, courses: Course[]): CourseMatch | null {
  const sorted = [...courses]
    .filter((c) => c.title.trim().length > 0)
    .sort((a, b) => {
      const statusDiff = statusRank(a.status) - statusRank(b.status);
      if (statusDiff !== 0) return statusDiff;
      return b.title.trim().length - a.title.trim().length;
    });

  for (const course of sorted) {
    const title = course.title.trim();
    const re = new RegExp(`(?:^|\\s)${escapeRegExp(title)}(?=\\s|$|[.,;:])`, "i");
    const match = text.match(re);
    if (match) {
      return { course, rest: removeMatch(text, match) };
    }
  }

  return null;
}

function tokenize(value: string): string[] {
  return value.toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

function numericTokens(tokens: string[]): string[] {
  return tokens.filter((t) => /^\d+$/.test(t));
}

function hasConflictingNumbers(queryTokens: string[], itemTokens: string[]): boolean {
  const qNums = numericTokens(queryTokens);
  const iNums = numericTokens(itemTokens);
  if (qNums.length === 0 || iNums.length === 0) return false;
  const iSet = new Set(iNums);
  return !qNums.every((n) => iSet.has(n));
}

function fuzzyMatchItem(queryName: string, items: GradeItem[]): GradeItem | null {
  const normQuery = queryName.trim().toLowerCase();
  if (!normQuery) return null;

  // 1. Exact case-insensitive match.
  const exact = items.find((item) => item.name.trim().toLowerCase() === normQuery);
  if (exact) return exact;

  const qTokens = tokenize(normQuery);
  const qSet = new Set(qTokens);

  // 2. Substring match (avoiding number conflicts such as "Quiz 3" matching "Quiz 1").
  let bestSub: GradeItem | null = null;
  let bestSubDiff = Number.POSITIVE_INFINITY;
  for (const item of items) {
    const normItem = item.name.trim().toLowerCase();
    if (!normItem) continue;
    if (!normItem.includes(normQuery) && !normQuery.includes(normItem)) continue;
    if (hasConflictingNumbers(qTokens, tokenize(normItem))) continue;
    const diff = Math.abs(normItem.length - normQuery.length);
    if (diff < bestSubDiff) {
      bestSub = item;
      bestSubDiff = diff;
    }
  }
  if (bestSub) return bestSub;

  // 3. Token overlap match (requiring agreement on numeric tokens if both sides have numbers).
  if (qSet.size === 0) return null;
  let bestOverlap: GradeItem | null = null;
  let bestScore = 0;
  for (const item of items) {
    const iTokens = tokenize(item.name);
    if (iTokens.length === 0) continue;
    if (hasConflictingNumbers(qTokens, iTokens)) continue;
    const iSet = new Set(iTokens);
    let shared = 0;
    for (const token of qSet) {
      if (iSet.has(token)) shared += 1;
    }
    if (shared === 0) continue;
    const ratio = shared / Math.max(qSet.size, iSet.size);
    const coverage = shared / qSet.size;
    if (coverage < 0.5) continue;
    if (ratio > bestScore) {
      bestScore = ratio;
      bestOverlap = item;
    }
  }
  return bestOverlap;
}

/** Parses natural-language quick-task input into structured task fields. */
export function parseQuickTask(
  input: string,
  courses: Course[],
  now = new Date(),
): ParsedQuickTask | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  let working = trimmed.replace(/^(?:add|task|todo|t)(?:\s+|$)/i, "");

  const priorityResult = extractPriority(working);
  working = priorityResult.rest;

  const dateResult = extractDueDate(working, now);
  working = dateResult.rest;

  const courseMatch = matchCourseByCode(working, courses);
  if (courseMatch) working = courseMatch.rest;

  const title = cleanText(working);
  if (!title) return null;

  return {
    title,
    courseId: courseMatch ? courseMatch.course.id : null,
    courseLabel: courseMatch ? formatCourseLabel(courseMatch.course) : null,
    dueDate: dateResult.dueDate,
    priority: priorityResult.priority,
  };
}

/** Parses quick-grade input (`grade CSC384 Quiz 3 9/10` or `CSC384 A2 84%`). */
export function parseQuickGrade(input: string, courses: Course[]): ParsedQuickGrade | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const explicitPrefix = hasGradePrefix(trimmed);
  const working = explicitPrefix ? trimmed.replace(GRADE_PREFIX_RE, "") : trimmed;

  let score: number;
  let possible: number | null;
  let beforeScore: string;

  const fraction = working.match(TRAILING_FRACTION_RE);
  if (fraction) {
    const rawScore = Number(fraction[1]);
    const rawPossible = Number(fraction[2]);
    if (
      !Number.isFinite(rawScore) ||
      !Number.isFinite(rawPossible) ||
      rawPossible <= 0 ||
      rawScore < 0 ||
      rawScore > 1000 ||
      rawPossible > 1000
    ) {
      return null;
    }
    score = rawScore;
    possible = rawPossible;
    beforeScore = working.slice(0, fraction.index);
  } else {
    const percent = working.match(TRAILING_PERCENT_RE);
    if (percent) {
      const rawScore = Number(percent[1]);
      if (!Number.isFinite(rawScore) || rawScore < 0 || rawScore > 100) return null;
      score = rawScore;
      possible = null;
      beforeScore = working.slice(0, percent.index);
    } else if (explicitPrefix) {
      const bare = working.match(TRAILING_NUMBER_RE);
      if (!bare) return null;
      const rawScore = Number(bare[1]);
      if (!Number.isFinite(rawScore) || rawScore < 0 || rawScore > 100) return null;
      score = rawScore;
      possible = null;
      beforeScore = working.slice(0, bare.index);
    } else {
      return null;
    }
  }

  const editableCourses = courses.filter(
    (c) => c.status === "in_progress" || c.status === "planned",
  );
  if (editableCourses.length === 0) return null;

  const courseMatch =
    matchCourseByCode(beforeScore, editableCourses) ??
    matchCourseByTitle(beforeScore, editableCourses);
  if (!courseMatch) return null;

  const itemText = cleanText(courseMatch.rest);
  if (!itemText) return null;

  const matchedItem = fuzzyMatchItem(itemText, courseMatch.course.items);
  if (matchedItem) {
    return {
      courseId: courseMatch.course.id,
      courseLabel: formatCourseLabel(courseMatch.course),
      itemId: matchedItem.id,
      itemName: matchedItem.name,
      score,
      possible,
      isNewItem: false,
    };
  }

  return {
    courseId: courseMatch.course.id,
    courseLabel: formatCourseLabel(courseMatch.course),
    itemId: null,
    itemName: itemText,
    score,
    possible,
    isNewItem: true,
  };
}
