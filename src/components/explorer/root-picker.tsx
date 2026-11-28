"use client";

import { rootName } from "@/engine/theory/chords";
import { cn } from "@/lib/utils";

export function RootPicker({ value, onChange, testIdPrefix = "root" }: { value: number; onChange: (pc: number) => void; testIdPrefix?: string }) {
  return (
    <div className="flex items-center gap-0.5" role="radiogroup" aria-label="Root">
      {Array.from({ length: 12 }, (_, pc) => (
        <button
          key={pc}
          role="radio"
          aria-checked={pc === value}
          data-testid={`${testIdPrefix}-${rootName(pc)}`}
          onClick={() => onChange(pc)}
          className={cn(
            "h-7 min-w-8 rounded px-1.5 text-xs font-semibold transition-colors",
            pc === value ? "bg-accent text-accent-foreground" : "bg-panel-2 text-muted hover:text-foreground",
          )}
        >
          {rootName(pc)}
        </button>
      ))}
    </div>
  );
}
