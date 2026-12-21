-- 005: add calendar_token to user_settings for live .ics subscription feeds.
--
-- Additive only: safe to run before deploying the code that needs it, and safe to re-run.
-- Try it on a Neon dev branch first.

BEGIN;

ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS calendar_token VARCHAR(64);

CREATE UNIQUE INDEX IF NOT EXISTS user_settings_calendar_token_idx
  ON user_settings (calendar_token)
  WHERE calendar_token IS NOT NULL;

COMMIT;
