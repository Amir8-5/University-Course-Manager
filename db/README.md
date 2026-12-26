# Database

The schema lives in `migrations/`, numbered in the order to apply them. Every
migration is safe to run more than once.

## Applying a migration

1. In the Neon console, create a branch from production and open its SQL Editor.
2. Paste the migration file and run it.
3. Point `DATABASE_URL` in `.env.local` at the branch and check the app with `npm run dev`.
4. Run the same file on the production branch **before** deploying code that needs it.
   Migrations are additive, so the code already deployed keeps working.

A new database needs every file, starting with `000_initial.sql`.

## Tests

`tests/db-postgres.test.ts` runs every migration and the Server Action queries
against an in-memory Postgres (PGlite), so `npm test` checks the SQL without a
Neon connection. `tests/library-*.test.ts`, `tests/calendar-sync.test.ts` and
`tests/syllabus/` do the same for the shared library, calendar feed and syllabus import.
