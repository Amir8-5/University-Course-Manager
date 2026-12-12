# Syllabus extraction evals

Measures how well each syllabus extractor reads a course's grading scheme, by comparing its answer with a hand-checked one for the same syllabus.

```powershell
npm run eval:syllabus                       # every extractor on every case
npm run eval:syllabus -- --extractor v2 --case phl --verbose
npm run eval:syllabus -- --repeat 3         # run each case 3 times to see how stable answers are
npm run eval:syllabus -- --local            # also run the real syllabi in local/
```

It needs `GROQ_API_KEY` in `.env.local`. Answers are cached in `.cache/` by extractor version, model and syllabus text, so a rerun only calls the model for what changed. Pass `--no-cache` to call it again anyway. Results go to `results/latest.md` and `results/latest.json`.

## What it measures

The headline is **cases passed**: give every item the same scores under the expected scheme and the extracted one, run both through the grading engine, and check the course grades agree within 0.5 points. That is what a student would notice. Three score patterns are tried, and the third puts the final exam at 30%, so a missed final-exam minimum shows up.

The other columns say where an extraction went wrong:

- **Component F1**: were the right grading components found, matched one to one by name?
- **Weights right**: share of expected components found with the right weight (within 0.25 points).
- **Counts and drops right**: share of matched components with the right number of items, drops and weights by rank.
- **Final-exam rule** and **Alt. weightings**: right or wrong, over the cases that have one.

## Cases

Each case is a folder in `cases/` with:

- `syllabus.txt`: the syllabus as text, the way the upload route sees a PDF.
- `expected.json`: `title`, `tags`, `aliases` (other fair names for a component) and `expected`, the right answer in the extractor's schema (`lib/syllabus/schema.ts`). The loader checks that its weights add up to 100 and that it only refers to its own components.

Committed syllabi are written for the evals. Real syllabi belong to their instructors and name them, so they go in `local/`, which is gitignored: the same layout, with `syllabus.pdf` allowed instead of text.
