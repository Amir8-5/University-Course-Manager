"use client";

import { TERM_SEASONS, formatTerm, parseTerm, type TermSeason } from "@/lib/terms";

type Props = {
  value: string | null;
  onChange: (term: string | null) => void;
  ariaLabelPrefix?: string;
};

export function TermPicker({
  value,
  onChange,
  ariaLabelPrefix = "Course term",
}: Props) {
  const currentYear = new Date().getFullYear();
  const parsed = parseTerm(value);
  const season = parsed?.season ?? "";
  const year = parsed?.year ?? currentYear;

  const years: number[] = [];
  for (let y = currentYear - 4; y <= currentYear + 5; y++) {
    years.push(y);
  }
  if (parsed && !years.includes(parsed.year)) {
    years.push(parsed.year);
    years.sort((a, b) => a - b);
  }

  return (
    <div className="flex items-center gap-2">
      <select
        aria-label={`${ariaLabelPrefix} season`}
        value={season}
        onChange={(e) => {
          const nextSeason = e.target.value as TermSeason | "";
          if (!nextSeason) {
            onChange(null);
            return;
          }
          onChange(formatTerm(nextSeason, parsed?.year ?? currentYear));
        }}
        className="win-input min-w-0 flex-1"
      >
        <option value="">No term</option>
        {TERM_SEASONS.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>

      {season ? (
        <select
          aria-label={`${ariaLabelPrefix} year`}
          value={year}
          onChange={(e) => {
            const nextYear = Number(e.target.value);
            if (Number.isFinite(nextYear)) {
              onChange(formatTerm(season, nextYear));
            }
          }}
          className="win-input w-24 shrink-0 font-mono tabular-nums"
        >
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      ) : null}
    </div>
  );
}
