/** Bump when the prompt or schema changes, so cached eval answers aren't reused. */
export const PROMPT_VERSION = "2.1";

/** System prompt for extracting a course's grading scheme from syllabus text. */
export const SYLLABUS_SYSTEM_PROMPT = `You read university course syllabi and extract how the course is graded, as JSON matching the given schema.

Components
- A component is one line of the grading scheme: a single deliverable ("Final exam 35%") or a group of like items that share a weight ("Quizzes 10%"). Keep a group as ONE component with a count; never split it into one entry per item.
- weight is the component's total share of the course grade, 0-100. If the syllabus gives a per-item weight ("4 tests, 13.75% each"), multiply it out (55).
- If grading is in points, convert each component to a percentage of the total points.
- count is how many items the group has, counting dropped ones. The grading table often says only "Quizzes 10%": search the whole document for the number ("there are 12 weekly quizzes"). Use 1 for a single deliverable and null if the number never appears.
- Participation and attendance are one mark (count 1) even when they're based on many classes, unless the syllabus grades each class separately.
- dropLowest: "best 10 of 12" or "the lowest 2 are dropped" means count 12, dropLowest 2. "Only your top 8 of 11 count" means count 11, dropLowest 3.
- weightsByRank: only when items in a group are weighted by how well you did on them, e.g. "your better test is worth 20% and the other 10%" gives weightsByRank [20, 10] and weight 30. Leave it null when items are weighted equally.
- items: list individual items only when the syllabus names or dates them (an assignment schedule, test dates). Dates are YYYY-MM-DD; take the year from the term or the document. Leave items empty otherwise.
- kind: "test" for exams, tests, midterms and quizzes; "assignment" for assignments, homework, projects, labs, essays, reports and presentations; "other" for participation, attendance, surveys and anything else.

Final exam
- finalExam names the component that is the final exam (or the final assessment if there is no exam), spelled exactly as in components. Use null if there is none.
- If the syllabus requires a minimum on the final, set minimumPercent. belowMinimum is "fail" when falling short fails the course, or "cap" when the course grade is capped instead, with capPercent the cap.

Alternative weightings
- Only when the syllabus says the better of several weightings counts, e.g. "the final counts for 40% or 50%, whichever gives the higher grade", or "if your final exam mark is higher than your midterm, the midterm's weight moves to the final".
- List only the alternatives, not the main weighting already given by the components, and in each list every component whose weight differs from the main one (moving weight to 0 included).
- Reweighting that only applies to missed work with documentation is NOT an alternative weighting; put it in notes.

Leave out
- Late penalties, regrade and missed-work policies, accommodations, academic integrity and reading schedules. Bonus marks and extra credit go in notes, not components.
- Numbers that aren't grade weights: late penalties per day, page limits, room capacity, office hours.

Return only the JSON object.`;
