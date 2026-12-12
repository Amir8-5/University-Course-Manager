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

## Results

`openai/gpt-oss-120b` on Groq, 12 December 2026, prompt 2.1. Each of the 9 committed cases ran 3 times per extractor:

| Extractor | Cases passed | Mean grade error | Component F1 | Weights right | Counts and drops right | Final-exam rule | Alt. weightings | Errors |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| v1 | 3/27 | 18.90 | 0.54 | 55% | 55% | 0% (24) | 0% (6) | 0 |
| v2 | 27/27 | 0.00 | 1.00 | 100% | 100% | 100% (24) | 100% (6) | 0 |

| Case | v1 grade error | v2 grade error |
| --- | --- | --- |
| ai-schedule-cap | ✗ 2.13, ✗ 2.13, ✗ 2.13 | ✓ 0.00, ✓ 0.00, ✓ 0.00 |
| history-unequal-essays | ✓ 0.00, ✓ 0.00, ✓ 0.00 | ✓ 0.00, ✓ 0.00, ✓ 0.00 |
| logic-final-minimum | ✗ 53.57, ✗ 53.57, ✗ 53.57 | ✓ 0.00, ✓ 0.00, ✓ 0.00 |
| ml-drops-rank-cap | ✗ 10.74, ✗ 10.74, ✗ 10.74 | ✓ 0.00, ✓ 0.00, ✓ 0.00 |
| os-best-of-three | ✗ 53.64, ✗ 53.64, ✗ 53.64 | ✓ 0.00, ✓ 0.00, ✓ 0.00 |
| quizzes-count-in-prose | ✗ 1.31, ✗ 1.31, ✗ 1.31 | ✓ 0.00, ✓ 0.00, ✓ 0.00 |
| se-project-points | ✗ 0.96, ✗ 0.96, ✗ 0.96 | ✓ 0.00, ✓ 0.00, ✓ 0.00 |
| sta100-best-of | ✗ 41.73, ✗ 41.73, ✗ 41.73 | ✓ 0.00, ✓ 0.00, ✓ 0.00 |
| stats-higher-of | ✗ 6.06, ✗ 6.06, ✗ 6.06 | ✓ 0.00, ✓ 0.00, ✓ 0.00 |

On the real PHL245 syllabus (in `local/`, not committed), v1's course grade is off by up to 53.57 points: it lists one row per test and quiz and misses the 40% minimum on the final. v2's is exact.

Read these with care:

- **What v1 gets wrong.** Most of v1's error comes from rules it can't express. It never reads a final-exam minimum, so the pattern with a 30% final shows the largest gaps. It also loses drops and alternative weightings.
- **Limits of the case set.** There are 9 cases, written alongside the v2 prompt. One rule in the prompt came from a failure here: participation is one mark even when it's based on attendance at 20 tutorials. So the results show v2 handles these patterns; they don't show how common those patterns are in real syllabi.
- **Keeping the eval honest.** Add real syllabi to `local/` and run with `--local`.
