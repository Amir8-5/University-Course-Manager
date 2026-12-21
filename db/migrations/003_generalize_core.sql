-- 003: generalize GPA scales (7 presets + prior academic record) and add course terms.
--
-- Additive only: the app before this migration keeps working against the new schema,
-- so run this before deploying the code that needs it. Safe to run more than once.
-- Try it on a Neon dev branch first.

BEGIN;

ALTER TABLE user_settings ALTER COLUMN gpa_scale_type TYPE VARCHAR(32);
ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS prior_credits REAL;
ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS prior_gpa REAL;

ALTER TABLE courses ADD COLUMN IF NOT EXISTS term VARCHAR(32);
CREATE INDEX IF NOT EXISTS courses_user_term_idx ON courses (user_id, term);

COMMIT;
