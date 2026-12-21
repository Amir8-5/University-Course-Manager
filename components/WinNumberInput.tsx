"use client";

import { ChevronDown, ChevronUp } from "lucide-react";

type Props = {
  id?: string;
  value: string | number;
  onValueChange: (value: string) => void;
  min?: number;
  max?: number;
  step?: number | "any";
  /** Increment used when clicking the retro ▲ / ▼ arrows (defaults to numeric `step` or 1). */
  buttonStep?: number;
  disabled?: boolean;
  required?: boolean;
  placeholder?: string;
  title?: string;
  "aria-label"?: string;
  /** Wrapper sizing/layout classes (e.g. `w-28 mt-1`). */
  className?: string;
  /** Extra classes for the inner `<input>` (e.g. `text-lg font-black`). */
  inputClassName?: string;
};

function clamp(n: number, min?: number, max?: number): number {
  let out = n;
  if (min !== undefined && out < min) out = min;
  if (max !== undefined && out > max) out = max;
  return out;
}

function roundToStep(n: number, step: number): number {
  const decimals = (step.toString().split(".")[1] ?? "").length;
  return Number(n.toFixed(Math.min(decimals + 2, 6)));
}

/**
 * Classic Windows 98 beveled numeric input with custom stacked ▲ / ▼ stepper arrows.
 */
export function WinNumberInput({
  id,
  value,
  onValueChange,
  min,
  max,
  step = "any",
  buttonStep,
  disabled = false,
  required,
  placeholder,
  title,
  "aria-label": ariaLabel,
  className = "w-28",
  inputClassName = "",
}: Props) {
  const delta = buttonStep ?? (typeof step === "number" && step > 0 ? step : 1);

  const nudge = (direction: 1 | -1) => {
    if (disabled) return;
    const raw = typeof value === "number" ? value : parseFloat(value);
    const base = Number.isFinite(raw) ? raw : min ?? 0;
    const next = clamp(roundToStep(base + direction * delta, delta), min, max);
    onValueChange(String(next));
  };

  const numericValue = typeof value === "number" ? value : parseFloat(value);
  const atMax = max !== undefined && Number.isFinite(numericValue) && numericValue >= max;
  const atMin = min !== undefined && Number.isFinite(numericValue) && numericValue <= min;

  return (
    <span
      className={`win-spin-wrap ${className}`}
      data-disabled={disabled ? "true" : undefined}
      title={title}
    >
      <input
        id={id}
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        required={required}
        disabled={disabled}
        placeholder={placeholder}
        aria-label={ariaLabel}
        onChange={(e) => onValueChange(e.target.value)}
        className={`win-spin-input win-no-spin font-mono tabular-nums ${inputClassName}`}
      />
      <span className="win-spin-stack">
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled || atMax}
          onClick={() => nudge(1)}
          aria-label={ariaLabel ? `Increase ${ariaLabel}` : "Increase value"}
          className="win-spin-btn"
        >
          <ChevronUp className="h-3 w-3 stroke-[3]" aria-hidden="true" />
        </button>
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled || atMin}
          onClick={() => nudge(-1)}
          aria-label={ariaLabel ? `Decrease ${ariaLabel}` : "Decrease value"}
          className="win-spin-btn"
        >
          <ChevronDown className="h-3 w-3 stroke-[3]" aria-hidden="true" />
        </button>
      </span>
    </span>
  );
}
