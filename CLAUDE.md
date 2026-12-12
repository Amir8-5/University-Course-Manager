@AGENTS.md

# Course Manager

Next.js 16 (App Router), React 19, TypeScript, Tailwind v4, Zustand, Clerk auth and Neon Postgres. Syllabus import uses LlamaParse and Groq.

## Commands

- `npm run dev`: dev server
- `npm run lint`, `npx tsc --noEmit`, `npm test` (Vitest): CI runs all three on every PR
- `npm run build`: production build

## Conventions

- Server Actions in `app/actions/` can be called by anyone with a direct POST. Every action calls `requireUserId()`, validates its input with the zod schemas in `lib/validation.ts`, and scopes every query to that user.
- Write a course and its grade items in one `sql.transaction([...])`. Don't issue them as separate statements.
- Components never call `saveCourseAction` directly. Course edits go through the store (`lib/store.ts`), which debounces them through the save queue (`lib/save-queue.ts`).
- Grading math lives in `lib/grading/` as pure functions with no React or database imports. Weights and percentages are on a 0–100 scale. Any change there needs a golden test (fixtures in `tests/grading/workbook-courses.ts`) or a property test (fast-check).
- Never run migrations or tests against the production Neon database. Use a Neon dev branch.
- Never put secrets in the repo or in chat. They belong in `.env.local`.

## Git and pull requests

- Don't credit Claude or any AI tool anywhere: no `Co-Authored-By` trailers in commits, and no "Generated with Claude Code" lines in PR descriptions or comments.
- Keep each PR to roughly 500–700 changed lines, not counting `package-lock.json`. Split larger work into stacked PRs, each based on the previous branch.
