# Course Manager

Track your university courses, grades and GPA, using the grading rules your syllabus actually has.

**[Live demo](https://university-course-manager.vercel.app)**. Click "Try without an account" to use it as a guest.

## Features

- **Real grading rules.** Weighted categories, dropped lowest scores, weights by rank, alternative weightings where the best one counts, and final exam minimums.
- **What do I need?** Shows the average you need on the remaining work, and on the final, for every letter grade.
- **Syllabus import.** Reads the grading scheme from a syllabus file or pasted text with an LLM, then shows a preview to check before anything is saved.
- **GPA.** Term and cumulative GPA with editable cutoffs, plus pass/fail courses. Choose from 4.0 (Canadian or US), 4.3, 9.0, 10.0, 12.0 and percentage scales.
- **Tasks and deadlines.** Graded work and your own tasks in one list, grouped by when they're due.
- **Calendar.** Subscribe to a live feed of your deadlines, download them as an `.ics` file, or import events from one.
- **Excel.** Download a workbook whose formulas follow the same grading rules, edit it and import it back.
- **Shared library.** Copy a grading scheme another student shared for the same course, without anyone's grades in it.
- **Guest mode.** Courses stay in your browser. With an account, they're saved to a database and follow you to any device. Syllabus import needs an account.

## How syllabus import works

1. **In the browser**, a PDF can be cropped to the pages that matter (`pdf-lib`), and the upload is gzipped with the native `CompressionStream`.
2. **On the server**, the size limit is checked again after unzipping. PDFs are read with `pdf-parse`, and other supported files go to LlamaParse.
3. **The cache is checked before any paid call.** Results are keyed by a SHA-256 of the prompt version, model and syllabus text, so a syllabus someone already imported costs nothing. Files for LlamaParse are also keyed by their contents, so the same file isn't read twice.
4. **A Groq model extracts the grading scheme** against a strict JSON Schema. The answer is validated with Zod, and the model gets one chance to fix an answer that doesn't match.
5. **You review it** and choose whether to apply it to the course.

Each account can import 2 new syllabi a day. The limit and the cache live in Postgres. A per-user advisory lock stops two simultaneous requests from both taking the last import, and a failed import is given back. For files LlamaParse reads, the import is taken before the file is sent, so uploading many at once can't get around the limit.

## Security

- Every Server Action checks who is signed in, validates its input with Zod and limits its queries to that user.
- Calendar imports from a URL can only reach public addresses. The check runs inside the connection's own DNS lookup, so a name that changes its answer (DNS rebinding) can't get past it.
- Uploads are limited before and after unzipping, so a small file can't expand to fill the server's memory.
- Reported library entries stay hidden if they're published again, and publishers can't rate or count copies of their own.
- Response headers stop other sites from showing the app in a frame.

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
- **Testing:** Vitest, fast-check property tests for the grading engine, PGlite to run the migrations and queries against an in-memory Postgres, HyperFormula to recalculate exported Excel formulas, and jsdom for dialogs

## Running locally

You need Node.js 22.12 or later, a [Neon](https://neon.tech) database and a [Clerk](https://clerk.com) application.

1. Install the dependencies with `npm install`.
2. Copy [`.env.example`](.env.example) to `.env.local` and fill in the database, Clerk, Groq and LlamaCloud keys.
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

## Legal, copyright and shared library

- **No university affiliation.** Course Manager is an independent project and is not affiliated with, endorsed by, or sponsored by the University of Toronto or any other institution listed in the app. University names and course codes are used solely to identify courses.
- **Shared library content and copyright.** The shared grading-scheme library stores only factual, structured grading rules (course code, term, title, category weights, drop rules, final-exam minimums, item dates, and an optional short note). It never stores or hosts syllabus files, syllabus prose, or student grades. Contributors must not paste verbatim syllabus text, copyrighted course materials, or personal information (such as instructor names or contact details) into notes or item names. By publishing a scheme to the library, you make that structured breakdown and note publicly available for other students to view and copy.
- **Syllabus import.** Uploaded syllabus files and pasted text are processed transiently in memory (`pdf-parse` for PDFs, LlamaParse for other formats, and Groq to extract structured JSON) and are not stored in the database; the parse cache stores only a SHA-256 hash key and the extracted JSON breakdown. Only upload materials you are permitted to use under your institution's policies.
- **Accuracy and no warranty.** Community-shared schemes and extracted breakdowns may be incomplete, outdated, or wrong. Always verify grading rules against your official course syllabus.
- **Removal and takedown requests.** Publishers can withdraw their own entries at any time, and signed-in users can report entries (entries are automatically hidden after 3 distinct reports). Instructors, university staff, or anyone else requesting removal for copyright, privacy, or accuracy reasons can open an issue on this repository.

## License

Copyright (C) 2026 Amir Diba.

Course Manager's source code is licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)** — see [LICENSE](LICENSE) for the full text. If you run a modified version on a public server, you must make the corresponding source code available under AGPL-3.0. This license applies to the application code; community-submitted grading schemes in the shared library are factual breakdowns shared for public reuse.
