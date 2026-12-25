-- 004: add work_status to grade_items and create standalone tasks table.
--
-- Additive only: the app before this migration keeps working against the new schema,
-- so run this before deploying the code that needs it. Safe to run more than once.
-- Try it on a Neon dev branch first.

BEGIN;

ALTER TABLE grade_items ADD COLUMN IF NOT EXISTS work_status VARCHAR(20) NOT NULL DEFAULT 'todo';
UPDATE grade_items SET work_status = 'graded' WHERE score IS NOT NULL AND work_status = 'todo';

CREATE TABLE IF NOT EXISTS tasks (
  id UUID PRIMARY KEY,
  user_id VARCHAR(255) NOT NULL,
  course_id UUID REFERENCES courses(id) ON DELETE SET NULL,
  title VARCHAR(255) NOT NULL,
  due_date DATE,
  status VARCHAR(20) NOT NULL DEFAULT 'todo',
  priority VARCHAR(10) NOT NULL DEFAULT 'medium',
  notes TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS tasks_user_id_idx ON tasks (user_id, position);
CREATE INDEX IF NOT EXISTS tasks_user_due_idx ON tasks (user_id, due_date);

COMMIT;
