/**
 * Shared grading-scheme library queries and mutations in Postgres (migration 006).
 * Server-only: never import from client components.
 */
import { neon } from "@neondatabase/serverless";
import { withFreshIds } from "../syllabus/fresh-ids";
import type { CourseImport } from "../syllabus/to-course";
import { DEFAULT_UNIVERSITY_ID, isUniversityId, type UniversityId } from "../universities";
import { codePrefix, isCodeQuery, normalizeCode } from "./code";
import {
  PublishSchemeInputSchema,
  RateSchemeInputSchema,
  ReportSchemeInputSchema,
  SharedSchemeSchema,
} from "./schema";
import {
  currentSchemeTerm,
  type LibraryEntryDetail,
  type LibraryStatus,
  type LibrarySummary,
  type MyPublishedScheme,
  type UserSchemeState,
} from "./types";

const PAGE_SIZE = 20;
const AUTO_HIDE_REPORTS = 3;
const MIN_RATINGS_TO_SHOW = 3;

let cachedSql: ReturnType<typeof neon<false, false>> | null = null;
function getSql() {
  if (!cachedSql) {
    cachedSql = neon(process.env.UNIVERSITY_DATABASE_URL || process.env.DATABASE_URL!, {
      fetchOptions: { cache: "no-store" },
    });
  }
  return cachedSql;
}

function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return String(value ?? "");
}

function toUniversityId(value: unknown): UniversityId {
  const s = String(value ?? "");
  return isUniversityId(s) ? s : DEFAULT_UNIVERSITY_ID;
}

function mapSummary(row: Record<string, unknown>): LibrarySummary {
  const ratingCount = Number(row.rating_count ?? 0);
  const avgRaw = row.rating_avg;
  const rating =
    ratingCount >= MIN_RATINGS_TO_SHOW && avgRaw !== null && avgRaw !== undefined
      ? Math.round(Number(avgRaw) * 10) / 10
      : null;

  return {
    id: String(row.id),
    university: toUniversityId(row.university),
    courseCode: String(row.course_code),
    codePrefix: String(row.code_prefix),
    term: String(row.term),
    title: String(row.title),
    creditHours: Number(row.credit_hours ?? 0.5),
    note: String(row.note ?? ""),
    copies: Number(row.copies ?? 0),
    rating,
    ratingCount,
    categoryCount: Number(row.category_count ?? 0),
    itemCount: Number(row.item_count ?? 0),
    publishedAt: toIso(row.published_at),
    updatedAt: toIso(row.updated_at),
  };
}

function parseSchemeJson(raw: unknown): CourseImport {
  const parsed = SharedSchemeSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  return {
    categories: [],
    items: [],
    schemes: [],
    finalCategoryId: null,
    finalExamRule: null,
    warnings: [],
    notes: [],
  };
}

export async function publishScheme(
  userId: string,
  rawInput: unknown,
): Promise<{ id: string; university: UniversityId; codePrefix: string; updated: boolean; hidden: boolean }> {
  const input = PublishSchemeInputSchema.parse(rawInput);
  const normalized = normalizeCode(input.courseCode);
  if (normalized.length < 2) throw new Error("Course code is too short");
  const prefix = codePrefix(normalized, input.university);
  // The entry is public, so it doesn't carry the IDs of the publisher's own course.
  const scheme = withFreshIds(input.scheme);

  const sql = getSql();
  const [existing] = await sql`
    SELECT id FROM scheme_library
    WHERE publisher_id = ${userId}
      AND university = ${input.university}
      AND course_code = ${normalized}
      AND term = ${input.term}
  `;

  const [row] = await sql`
    INSERT INTO scheme_library (
      publisher_id, university, course_code, code_prefix, term,
      title, credit_hours, note, scheme, source_course_id, status, updated_at
    )
    VALUES (
      ${userId}, ${input.university}, ${normalized}, ${prefix}, ${input.term},
      ${input.title}, ${input.creditHours}, ${input.note}, ${JSON.stringify(scheme)}::jsonb,
      ${input.sourceCourseId}, 'published', now()
    )
    ON CONFLICT (publisher_id, university, course_code, term) DO UPDATE SET
      code_prefix = EXCLUDED.code_prefix,
      title = EXCLUDED.title,
      credit_hours = EXCLUDED.credit_hours,
      note = EXCLUDED.note,
      scheme = EXCLUDED.scheme,
      source_course_id = EXCLUDED.source_course_id,
      -- Publishing again must not undo moderation: an entry that was hidden stays hidden.
      status = CASE
        WHEN scheme_library.status = 'hidden'
          OR (SELECT COUNT(*) FROM scheme_reports r WHERE r.scheme_id = scheme_library.id) >= ${AUTO_HIDE_REPORTS}
        THEN 'hidden' ELSE 'published' END,
      updated_at = now()
    RETURNING id, university, code_prefix, status
  `;

  return {
    id: String(row.id),
    university: toUniversityId(row.university),
    codePrefix: String(row.code_prefix),
    updated: Boolean(existing),
    hidden: row.status === "hidden",
  };
}

export async function withdrawScheme(
  userId: string,
  schemeId: string,
): Promise<{ university: UniversityId; codePrefix: string } | null> {
  const sql = getSql();
  const [row] = await sql`
    UPDATE scheme_library
    SET status = CASE WHEN status = 'hidden' THEN 'hidden' ELSE 'withdrawn' END, updated_at = now()
    WHERE id = ${schemeId} AND publisher_id = ${userId}
    RETURNING university, code_prefix
  `;
  if (!row) return null;
  return {
    university: toUniversityId(row.university),
    codePrefix: String(row.code_prefix),
  };
}

export async function listMyPublishedForCourse(
  userId: string,
  sourceCourseId: string,
): Promise<MyPublishedScheme[]> {
  const sql = getSql();
  const rows = await sql`
    SELECT id, university, course_code, term, title, note, status, source_course_id, updated_at
    FROM scheme_library
    WHERE publisher_id = ${userId}
      AND source_course_id = ${sourceCourseId}
      AND status = 'published'
    ORDER BY updated_at DESC
  `;
  return rows.map((r) => ({
    id: String(r.id),
    university: toUniversityId(r.university),
    courseCode: String(r.course_code),
    term: String(r.term),
    title: String(r.title),
    note: String(r.note ?? ""),
    status: String(r.status) as LibraryStatus,
    sourceCourseId: r.source_course_id ? String(r.source_course_id) : null,
    updatedAt: toIso(r.updated_at),
  }));
}

export async function searchLibrary(params: {
  university: UniversityId;
  query: string;
  page?: number;
  currentTerm?: string;
}): Promise<{ entries: LibrarySummary[]; hasMore: boolean }> {
  const sql = getSql();
  const page = Math.max(1, Math.min(10, Math.floor(params.page ?? 1)));
  const offset = (page - 1) * PAGE_SIZE;
  const term = params.currentTerm ?? currentSchemeTerm();
  const qRaw = params.query.trim();
  const limit = PAGE_SIZE + 1;

  let rows: Record<string, unknown>[];

  if (isCodeQuery(qRaw)) {
    const qNorm = normalizeCode(qRaw);
    const qPrefix = codePrefix(qNorm, params.university);
    const likePattern = `${qNorm}%`;

    rows = await sql`
      SELECT
        s.id, s.university, s.course_code, s.code_prefix, s.term,
        s.title, s.credit_hours, s.note, s.copies, s.published_at, s.updated_at,
        COALESCE(jsonb_array_length(s.scheme->'categories'), 0)::int AS category_count,
        COALESCE(jsonb_array_length(s.scheme->'items'), 0)::int AS item_count,
        COUNT(r.stars)::int AS rating_count,
        AVG(r.stars)::float8 AS rating_avg,
        (COALESCE(SUM(r.stars), 0)::float8 + 10.5) / (COUNT(r.stars)::float8 + 3.0) AS smoothed_rating,
        CASE
          WHEN s.course_code = ${qNorm} THEN 0
          WHEN s.code_prefix = ${qPrefix} THEN 1
          WHEN s.course_code LIKE ${likePattern} THEN 2
          ELSE 3
        END AS match_rank
      FROM scheme_library s
      LEFT JOIN scheme_ratings r ON r.scheme_id = s.id
      WHERE s.status = 'published'
        AND s.university = ${params.university}
        AND (s.course_code LIKE ${likePattern} OR s.code_prefix = ${qPrefix})
      GROUP BY s.id
      ORDER BY
        match_rank ASC,
        CASE WHEN s.term = ${term} THEN 0 ELSE 1 END ASC,
        s.term DESC,
        smoothed_rating DESC,
        s.copies DESC,
        s.published_at DESC
      LIMIT ${limit} OFFSET ${offset}
    `;
  } else {
    rows = await sql`
      SELECT
        s.id, s.university, s.course_code, s.code_prefix, s.term,
        s.title, s.credit_hours, s.note, s.copies, s.published_at, s.updated_at,
        COALESCE(jsonb_array_length(s.scheme->'categories'), 0)::int AS category_count,
        COALESCE(jsonb_array_length(s.scheme->'items'), 0)::int AS item_count,
        COUNT(r.stars)::int AS rating_count,
        AVG(r.stars)::float8 AS rating_avg,
        (COALESCE(SUM(r.stars), 0)::float8 + 10.5) / (COUNT(r.stars)::float8 + 3.0) AS smoothed_rating,
        word_similarity(${qRaw}, s.title) AS sim
      FROM scheme_library s
      LEFT JOIN scheme_ratings r ON r.scheme_id = s.id
      WHERE s.status = 'published'
        AND s.university = ${params.university}
        AND word_similarity(${qRaw}, s.title) >= 0.4
      GROUP BY s.id
      ORDER BY
        sim DESC,
        CASE WHEN s.term = ${term} THEN 0 ELSE 1 END ASC,
        s.term DESC,
        smoothed_rating DESC,
        s.copies DESC,
        s.published_at DESC
      LIMIT ${limit} OFFSET ${offset}
    `;
  }

  const hasMore = rows.length > PAGE_SIZE;
  const entries = rows.slice(0, PAGE_SIZE).map(mapSummary);
  return { entries, hasMore };
}

export async function getPublishedEntry(schemeId: string): Promise<LibraryEntryDetail | null> {
  const sql = getSql();
  const [row] = await sql`
    SELECT
      s.id, s.university, s.course_code, s.code_prefix, s.term,
      s.title, s.credit_hours, s.note, s.scheme, s.copies, s.published_at, s.updated_at,
      COALESCE(jsonb_array_length(s.scheme->'categories'), 0)::int AS category_count,
      COALESCE(jsonb_array_length(s.scheme->'items'), 0)::int AS item_count,
      COUNT(r.stars)::int AS rating_count,
      AVG(r.stars)::float8 AS rating_avg
    FROM scheme_library s
    LEFT JOIN scheme_ratings r ON r.scheme_id = s.id
    WHERE s.id = ${schemeId} AND s.status = 'published'
    GROUP BY s.id
  `;
  if (!row) return null;
  return {
    ...mapSummary(row),
    scheme: parseSchemeJson(row.scheme),
  };
}

export async function getPublishedByPrefix(
  university: UniversityId,
  prefixRaw: string,
  currentTerm: string = currentSchemeTerm(),
): Promise<LibraryEntryDetail[]> {
  const sql = getSql();
  const prefix = codePrefix(prefixRaw, university);
  const rows = await sql`
    SELECT
      s.id, s.university, s.course_code, s.code_prefix, s.term,
      s.title, s.credit_hours, s.note, s.scheme, s.copies, s.published_at, s.updated_at,
      COALESCE(jsonb_array_length(s.scheme->'categories'), 0)::int AS category_count,
      COALESCE(jsonb_array_length(s.scheme->'items'), 0)::int AS item_count,
      COUNT(r.stars)::int AS rating_count,
      AVG(r.stars)::float8 AS rating_avg,
      (COALESCE(SUM(r.stars), 0)::float8 + 10.5) / (COUNT(r.stars)::float8 + 3.0) AS smoothed_rating
    FROM scheme_library s
    LEFT JOIN scheme_ratings r ON r.scheme_id = s.id
    WHERE s.status = 'published'
      AND s.university = ${university}
      AND s.code_prefix = ${prefix}
    GROUP BY s.id
    ORDER BY
      CASE WHEN s.term = ${currentTerm} THEN 0 ELSE 1 END ASC,
      s.term DESC,
      smoothed_rating DESC,
      s.copies DESC,
      s.published_at DESC
    LIMIT 50
  `;
  return rows.map((row) => ({
    ...mapSummary(row),
    scheme: parseSchemeJson(row.scheme),
  }));
}

export async function listSitemapEntries(): Promise<
  Array<{ university: UniversityId; codePrefix: string; lastModified: string }>
> {
  const sql = getSql();
  const rows = await sql`
    SELECT university, code_prefix, MAX(updated_at) AS last_modified
    FROM scheme_library
    WHERE status = 'published'
    GROUP BY university, code_prefix
    ORDER BY university ASC, code_prefix ASC
    LIMIT 5000
  `;
  return rows.map((r) => ({
    university: toUniversityId(r.university),
    codePrefix: String(r.code_prefix),
    lastModified: toIso(r.last_modified),
  }));
}

/**
 * Counts a user's first copy of someone else's scheme. One statement, so the
 * copy and the counter can't drift apart. Publishers don't count: copying is
 * also what lets a user rate, and they shouldn't rate their own scheme.
 */
export async function recordSchemeCopy(userId: string, schemeId: string): Promise<boolean> {
  const sql = getSql();
  const [counted] = await sql`
    WITH copied AS (
      INSERT INTO scheme_copies (scheme_id, user_id)
      SELECT id, ${userId} FROM scheme_library
      WHERE id = ${schemeId} AND status = 'published' AND publisher_id <> ${userId}
      ON CONFLICT (scheme_id, user_id) DO NOTHING
      RETURNING scheme_id
    )
    UPDATE scheme_library
    SET copies = copies + 1
    WHERE id IN (SELECT scheme_id FROM copied)
    RETURNING id
  `;
  return Boolean(counted);
}

export async function rateScheme(
  userId: string,
  rawInput: unknown,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const sql = getSql();
  const { schemeId, stars } = RateSchemeInputSchema.parse(rawInput);

  const [copied] = await sql`
    SELECT 1 FROM scheme_copies c
    JOIN scheme_library s ON s.id = c.scheme_id
    WHERE c.scheme_id = ${schemeId} AND c.user_id = ${userId} AND s.publisher_id <> ${userId}
  `;
  if (!copied) {
    return { ok: false, error: "You can only rate a grading scheme after copying it." };
  }

  await sql`
    INSERT INTO scheme_ratings (scheme_id, user_id, stars, updated_at)
    VALUES (${schemeId}, ${userId}, ${stars}, now())
    ON CONFLICT (scheme_id, user_id) DO UPDATE SET
      stars = EXCLUDED.stars,
      updated_at = now()
  `;
  return { ok: true };
}

export async function reportScheme(
  userId: string,
  rawInput: unknown,
): Promise<{ hidden: boolean; university: UniversityId; codePrefix: string } | null> {
  const sql = getSql();
  const { schemeId, reason } = ReportSchemeInputSchema.parse(rawInput);

  const [exists] = await sql`
    SELECT university, code_prefix FROM scheme_library WHERE id = ${schemeId} AND status = 'published'
  `;
  if (!exists) return null;

  await sql`
    INSERT INTO scheme_reports (scheme_id, user_id, reason)
    VALUES (${schemeId}, ${userId}, ${reason})
    ON CONFLICT (scheme_id, user_id) DO UPDATE SET
      reason = EXCLUDED.reason,
      created_at = now()
  `;

  const [countRow] = await sql`
    SELECT COUNT(*)::int AS cnt FROM scheme_reports WHERE scheme_id = ${schemeId}
  `;
  const count = Number(countRow?.cnt ?? 0);
  let hidden = false;
  if (count >= AUTO_HIDE_REPORTS) {
    await sql`
      UPDATE scheme_library SET status = 'hidden', updated_at = now()
      WHERE id = ${schemeId} AND status = 'published'
    `;
    hidden = true;
  }

  return {
    hidden,
    university: toUniversityId(exists.university),
    codePrefix: String(exists.code_prefix),
  };
}

export async function getUserSchemeStates(
  userId: string,
  schemeIds: string[],
): Promise<Record<string, UserSchemeState>> {
  const sql = getSql();
  const uniqueIds = [...new Set(schemeIds)];
  if (uniqueIds.length === 0) return {};

  const out: Record<string, UserSchemeState> = {};
  for (const id of uniqueIds) {
    out[id] = { hasCopied: false, myRating: null, hasReported: false };
  }

  const [copies, ratings, reports] = await Promise.all([
    sql`SELECT scheme_id FROM scheme_copies WHERE user_id = ${userId} AND scheme_id = ANY(${uniqueIds}::uuid[])`,
    sql`SELECT scheme_id, stars FROM scheme_ratings WHERE user_id = ${userId} AND scheme_id = ANY(${uniqueIds}::uuid[])`,
    sql`SELECT scheme_id FROM scheme_reports WHERE user_id = ${userId} AND scheme_id = ANY(${uniqueIds}::uuid[])`,
  ]);

  for (const r of copies) {
    const id = String(r.scheme_id);
    if (out[id]) out[id].hasCopied = true;
  }
  for (const r of ratings) {
    const id = String(r.scheme_id);
    if (out[id]) out[id].myRating = Number(r.stars);
  }
  for (const r of reports) {
    const id = String(r.scheme_id);
    if (out[id]) out[id].hasReported = true;
  }
  return out;
}
