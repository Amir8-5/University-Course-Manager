"use client";

import { useId, useMemo, useState } from "react";
import { GraduationCap } from "lucide-react";
import {
  filterUniversities,
  getUniversity,
  saveUniversity,
  type UniversityId,
} from "@/lib/universities";

type Props = {
  value: UniversityId;
  onChange: (id: UniversityId) => void;
  persist?: boolean;
  id?: string;
  compact?: boolean;
};

export function UniversityPicker({ value, onChange, persist = true, id, compact = false }: Props) {
  const listboxId = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  const selected = getUniversity(value);
  const filtered = useMemo(() => filterUniversities(query), [query]);

  const choose = (nextId: UniversityId) => {
    onChange(nextId);
    if (persist) saveUniversity(nextId);
    setQuery("");
    setOpen(false);
  };

  if (compact && !open) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
        <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
        <span>University:</span>
        <span className="font-bold text-foreground">{selected.name}</span>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="underline font-bold text-primary hover:opacity-80 cursor-pointer"
        >
          (change)
        </button>
      </span>
    );
  }

  return (
    <div className="relative">
      <div className="flex gap-2">
        <input
          id={id}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          value={open ? query : selected.name}
          placeholder="Search university (e.g. UofT, Waterloo)..."
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          className="win-input block w-full text-sm"
        />
        {open ? (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setOpen(false);
            }}
            className="win-btn px-2 text-xs"
          >
            Done
          </button>
        ) : null}
      </div>

      {open ? (
        <ul
          id={listboxId}
          role="listbox"
          className="win-window absolute left-0 right-0 top-full z-40 mt-1 max-h-56 overflow-y-auto bg-[var(--win-face)] p-1"
        >
          {filtered.length === 0 ? (
            <li className="px-3 py-2 text-xs text-muted-foreground">
              No matching university.
            </li>
          ) : (
            filtered.map((u) => (
              <li key={u.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={u.id === value}
                  onClick={() => choose(u.id as UniversityId)}
                  className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs cursor-pointer ${
                    u.id === value
                      ? "bg-accent font-black text-accent-foreground"
                      : "text-foreground hover:bg-[var(--win-face-alt)]"
                  }`}
                >
                  <span>{u.name}</span>
                  <span className="font-mono text-[10px] opacity-75">{u.shortName}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}
