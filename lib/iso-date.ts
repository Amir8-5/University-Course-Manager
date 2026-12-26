/** True for a real calendar date written YYYY-MM-DD: 2026-02-28 is one, 2026-02-30 isn't. */
export function isIsoDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(year, month - 1, day));
  d.setUTCFullYear(year);
  return year > 0 && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}
