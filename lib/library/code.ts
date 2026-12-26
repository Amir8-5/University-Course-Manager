import { DEFAULT_UNIVERSITY_ID, getUniversity, type UniversityId } from "../universities";

/**
 * Normalize a course code for storage and matching:
 * uppercase, remove spaces, `-`, `_`, `/` and `.`, keep only `[A-Z0-9]`, max 16 chars.
 */
export function normalizeCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[\s\-_/.]+/g, "")
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 16);
}

/**
 * Compute the searchable prefix for a normalized course code at a university.
 * For UofT, strips the campus/term suffix (e.g. `CSC384H1` -> `CSC384`, `MAT137Y1` -> `MAT137`).
 */
export function codePrefix(rawCode: string, universityId: UniversityId = DEFAULT_UNIVERSITY_ID): string {
  const normalized = normalizeCode(rawCode);
  if (!normalized) return "";
  const university = getUniversity(universityId);
  return university.prefix ? university.prefix(normalized) : normalized;
}

/** A search query containing a digit is treated as a course code; otherwise as a title. */
export function isCodeQuery(raw: string): boolean {
  return /\d/.test(raw);
}

/** Codes can be searched from 2 characters, titles from 3. */
export function isLongEnough(query: string): boolean {
  return query.length >= (isCodeQuery(query) ? 2 : 3);
}
