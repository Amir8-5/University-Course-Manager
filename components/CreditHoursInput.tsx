"use client";

import { WinNumberInput } from "./WinNumberInput";

const CREDIT_PRESETS = ["0.5", "1", "3", "4", "5"] as const;

type Props = {
  value: number | string;
  onChange: (next: string) => void;
  id?: string;
  ariaLabel?: string;
};

export function CreditHoursInput({
  value,
  onChange,
  id,
  ariaLabel = "Credit hours",
}: Props) {
  const numeric = typeof value === "number" ? value : parseFloat(value);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <WinNumberInput
        id={id}
        min={0}
        max={100}
        step={0.5}
        buttonStep={0.5}
        value={value}
        onValueChange={onChange}
        aria-label={ariaLabel}
        className="w-24 shrink-0"
      />
      <div
        className="flex flex-wrap items-center gap-1"
        role="group"
        aria-label="Quick credit presets"
      >
        {CREDIT_PRESETS.map((preset) => {
          const isActive =
            Number.isFinite(numeric) && Math.abs(numeric - Number(preset)) < 1e-9;
          return (
            <button
              key={preset}
              type="button"
              aria-pressed={isActive}
              onClick={() => onChange(preset)}
              className={`win-btn px-2 py-1 font-mono text-xs tabular-nums ${
                isActive ? "win-btn-accent" : ""
              }`}
            >
              {preset}
            </button>
          );
        })}
      </div>
    </div>
  );
}
