-- 006: shared grading-scheme library with search, ratings, copies and reports.
--
-- Additive only: safe to run before deploying the code that needs it, and safe to re-run.
-- Try it on a Neon dev branch first.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS scheme_library (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  publisher_id     TEXT NOT NULL,
  university       TEXT NOT NULL DEFAULT 'uoft',
  course_code      TEXT NOT NULL,
  code_prefix      TEXT NOT NULL,
  term             TEXT NOT NULL,
  title            TEXT NOT NULL,
  credit_hours     REAL NOT NULL DEFAULT 0.5 CHECK (credit_hours >= 0 AND credit_hours <= 100),
  note             TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 200),
  scheme           JSONB NOT NULL,
  source_course_id UUID,
  status           TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'withdrawn', 'hidden')),
  copies           INTEGER NOT NULL DEFAULT 0 CHECK (copies >= 0),
  published_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (publisher_id, university, course_code, term)
);

CREATE INDEX IF NOT EXISTS scheme_library_prefix_idx
  ON scheme_library (university, code_prefix)
  WHERE status = 'published';

CREATE INDEX IF NOT EXISTS scheme_library_code_like_idx
  ON scheme_library (university, course_code text_pattern_ops)
  WHERE status = 'published';

CREATE INDEX IF NOT EXISTS scheme_library_title_trgm_idx
  ON scheme_library USING gin (title gin_trgm_ops)
  WHERE status = 'published';

CREATE TABLE IF NOT EXISTS scheme_ratings (
  scheme_id  UUID NOT NULL REFERENCES scheme_library(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL,
  stars      SMALLINT NOT NULL CHECK (stars BETWEEN 1 AND 5),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (scheme_id, user_id)
);

CREATE TABLE IF NOT EXISTS scheme_copies (
  scheme_id  UUID NOT NULL REFERENCES scheme_library(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (scheme_id, user_id)
);

CREATE TABLE IF NOT EXISTS scheme_reports (
  scheme_id  UUID NOT NULL REFERENCES scheme_library(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL,
  reason     TEXT NOT NULL CHECK (char_length(reason) <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (scheme_id, user_id)
);

COMMIT;
