-- 001: grading categories, points earned/possible, due dates, pass/fail and item order.
--
-- Additive only: the app before this migration keeps working against the new schema,
-- so run this before deploying the code that needs it. Safe to run more than once.
-- Try it on a Neon dev branch first.

BEGIN;

-- Categories, alternative schemes, the final-exam rule and bonus, as one validated document.
ALTER TABLE courses ADD COLUMN IF NOT EXISTS grading JSONB;
ALTER TABLE courses ADD COLUMN IF NOT EXISTS pass_fail BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE grade_items ADD COLUMN IF NOT EXISTS category_id UUID;
ALTER TABLE grade_items ADD COLUMN IF NOT EXISTS possible REAL;
ALTER TABLE grade_items ADD COLUMN IF NOT EXISTS due_date DATE;
ALTER TABLE grade_items ADD COLUMN IF NOT EXISTS position INTEGER NOT NULL DEFAULT 0;

-- Number existing items in the order they were written, for courses not numbered yet.
UPDATE grade_items g
SET position = numbered.n
FROM (
  SELECT id, (row_number() OVER (PARTITION BY course_id ORDER BY ctid) - 1)::int AS n
  FROM grade_items
  WHERE course_id IN (
    SELECT course_id FROM grade_items GROUP BY course_id HAVING max(position) = 0
  )
) numbered
WHERE g.id = numbered.id;

-- Postgres doesn't index foreign keys on its own; every load filters by these.
CREATE INDEX IF NOT EXISTS courses_user_id_idx ON courses (user_id);
CREATE INDEX IF NOT EXISTS grade_items_course_position_idx ON grade_items (course_id, position);

COMMIT;
