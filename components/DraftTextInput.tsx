"use client";

import { useState, type InputHTMLAttributes } from "react";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "onBlur"> & {
  value: string;
  onValueChange: (value: string) => void;
};

/**
 * A text box for a value the store tidies up on every change. It shows exactly what's being
 * typed until focus leaves, so a space at the end or an emptied box isn't "corrected" mid-word.
 */
export function DraftTextInput({ value, onValueChange, ...props }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      {...props}
      value={draft ?? value}
      onChange={(e) => {
        setDraft(e.target.value);
        onValueChange(e.target.value);
      }}
      onBlur={() => setDraft(null)}
    />
  );
}
