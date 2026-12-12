/** Words that mark the parts of a syllabus about grading. */
const GRADING_TERMS =
  /%|\bweight|\bworth\b|\bgrad(?:e|ed|es|ing)\b|\bmarks?\b|\bmarking\b|\bevaluation|\bassessment|\bdrop|\bbest\b|\blowest\b|\bfinal\b|\bmidterm|\bexam|\btests?\b|\bquiz|\bassignment|\bproject|\bparticipation|\bdue\b|\bpoints?\b/gi;

/** Blocks longer than this many lines are split, since PDF text often has no blank lines. */
const LINES_PER_BLOCK = 15;

function blocks(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .flatMap((block) => {
      const lines = block.split("\n");
      const out: string[] = [];
      for (let i = 0; i < lines.length; i += LINES_PER_BLOCK) out.push(lines.slice(i, i + LINES_PER_BLOCK).join("\n"));
      return out;
    })
    .map((b) => b.trim())
    .filter((b) => b.length > 0);
}

/**
 * Shortens a syllabus to `maxChars`, keeping the parts about grading.
 *
 * The opening block stays (it usually names the course and term, which dates
 * need), then blocks are kept by how many grading terms they mention, and
 * put back in document order. Grading tables sit anywhere in a syllabus, so
 * cutting from the end, as v1 did, can lose them.
 */
export function selectRelevantText(text: string, maxChars: number): { text: string; truncated: boolean } {
  if (text.length <= maxChars) return { text, truncated: false };

  const all = blocks(text);
  const scored = all.map((b, i) => ({ i, b, score: i === 0 ? Infinity : (b.match(GRADING_TERMS)?.length ?? 0) }));
  const kept = new Set<number>();
  let used = 0;
  for (const { i, b, score } of [...scored].sort((x, y) => y.score - x.score || x.i - y.i)) {
    if (score === 0) break;
    const cost = b.length + 7; // room for the gap marker
    if (used + cost > maxChars) continue;
    kept.add(i);
    used += cost;
  }

  const parts: string[] = [];
  let last = -1;
  for (let i = 0; i < all.length; i++) {
    if (!kept.has(i)) continue;
    if (last !== -1 && i !== last + 1) parts.push("[...]");
    parts.push(all[i]);
    last = i;
  }
  return { text: parts.join("\n\n").slice(0, maxChars), truncated: true };
}
