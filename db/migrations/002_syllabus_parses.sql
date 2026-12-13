-- 002: the daily syllabus-parse limit and a shared parse cache, kept in Postgres so
-- they hold across serverless instances. Until now both lived in each instance's memory.
--
-- Additive only: run this before deploying the code that needs it. Safe to run more
-- than once. Try it on a Neon dev branch first.

BEGIN;

-- One row per parse that called the model. A user may start a parse while they have
-- fewer than the daily limit in the last 24 hours; a failed parse deletes its row.
CREATE TABLE IF NOT EXISTS syllabus_parses (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS syllabus_parses_user_time_idx ON syllabus_parses (user_id, created_at);

-- What the model read from a syllabus, keyed by a SHA-256 of the prompt version, model
-- and syllabus text. Holds the grading scheme only: not the text, not who uploaded it.
-- Students in the same course upload the same syllabus, so most repeats are free.
CREATE TABLE IF NOT EXISTS syllabus_parse_cache (
  key TEXT PRIMARY KEY,
  extraction JSONB NOT NULL,
  truncated BOOLEAN NOT NULL,
  hits INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMIT;
