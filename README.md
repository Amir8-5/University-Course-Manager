# Course Manager

Track your university courses, grades and GPA, using the grading rules your syllabus actually has.

**[Live demo](https://university-course-manager.vercel.app)**. Click "Try without an account" to use it as a guest.

## Features

- **Real grading rules.** Weighted categories, dropped lowest scores, weights by rank, alternative weightings where the best one counts, and final exam minimums.
- **What do I need?** Shows the average you need on the remaining work, and on the final, for every letter grade.
- **Syllabus import.** Reads the grading scheme from a syllabus file or pasted text with an LLM, then shows a preview to check before anything is saved.
- **GPA.** Term and cumulative GPA on a 4.0 or 9.0 scale with editable cutoffs, plus pass/fail courses.
- **Due dates.** Export them as a calendar file.
- **Guest mode.** Courses stay in your browser. With an account, they're saved to a database and follow you to any device. Syllabus import needs an account.

## How syllabus import works

1. **In the browser**, a PDF can be cropped to the pages that matter (`pdf-lib`), and the upload is gzipped with the native `CompressionStream`.
2. **On the server**, PDFs are read with `pdf-parse`. Other supported files go to LlamaParse.
3. **The cache is checked first.** Results are keyed by a SHA-256 of the prompt version, model and syllabus text, so a syllabus someone already imported costs nothing.
4. **A Groq model extracts the grading scheme** against a strict JSON Schema. The answer is validated with Zod, and the model gets one chance to fix an answer that doesn't match.
5. **You review it** and choose whether to apply it to the course.

Each account can import 2 new syllabi a day. The limit and the cache live in Postgres. A per-user advisory lock stops two simultaneous requests from both taking the last import, and a failed import is given back.

## Extraction evals

`evals/syllabus` compares each extractor with hand-checked answers by running both through the grading engine. A case passes when the course grades agree within 0.5 points.

| Extractor | Runs passed | Mean grade error |
| --- | --- | --- |
| v1 | 3 of 27 | 18.90 points |
| v2 (current) | 27 of 27 | 0.00 points |

That is 9 cases run 3 times each on `openai/gpt-oss-120b`. The cases were written alongside the v2 prompt, so they show that v2 handles these grading patterns, not how it does on every real syllabus. [The eval README](evals/syllabus/README.md) has the method, full results and limits.

## Tech stack

- **App:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, Zustand
- **Data and auth:** Neon Postgres, Clerk
- **Syllabus import:** Groq, LlamaParse, `pdf-parse`, `pdf-lib`, Zod
- **Testing:** Vitest, fast-check property tests for the grading engine, and PGlite to run the migrations and queries against an in-memory Postgres

## Running locally

You need Node.js 20 or later, a [Neon](https://neon.tech) database and a [Clerk](https://clerk.com) application.

1. Install the dependencies with `npm install`.
2. Create `.env.local` in the project root.

   ```
   # Database
   DATABASE_URL=postgresql://...

   # Clerk
   NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_...
   CLERK_SECRET_KEY=sk_...

   # Syllabus import
   GROQ_API_KEY=gsk_...
   GROQ_MODEL=openai/gpt-oss-120b
   LLAMA_CLOUD_API_KEY=llx-...

   # Optional. Requests with this token skip the daily import limit.
   ADMIN_TOKEN=...
   ```

3. Apply every migration in `db/migrations` in order. See [the database README](db/README.md).
4. Run `npm run dev` and open [http://localhost:3000](http://localhost:3000).

## Checks

```
npm run lint
npx tsc --noEmit
npm test
npm run eval:syllabus   # calls Groq, so it needs GROQ_API_KEY
```

CI runs the first three on every pull request.
