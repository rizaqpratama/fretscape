"use client";

import { X } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { eventAlternatives } from "@/engine/fingering";
import { midiToName } from "@/engine/music/pitch";
import type { Song } from "@/engine/music/schema";
import { toEnginePreferences } from "@/features/fingering/preferences";
import { useProjectStore } from "@/stores/project-store";

const FINGER = ["T", "1", "2", "3", "4"];

/** Popover listing other positions for one note/chord, ranked against its neighbours. */
export function NoteAlternatives({
  song,
  trackId,
  noteId,
  x,
  y,
  onClose,
}: {
  song: Song;
  trackId: string;
  noteId: string;
  x: number;
  y: number;
  onClose: () => void;
}) {
  const setEventPositions = useProjectStore((s) => s.setEventPositions);
  const fingeringPrefs = useProjectStore((s) => s.fingeringPrefs);
  const ref = useRef<HTMLDivElement>(null);
  const track = song.tracks.find((t) => t.id === trackId)!;
  const data = useMemo(
    () => eventAlternatives(song, trackId, noteId, 6, toEnginePreferences(fingeringPrefs)),
    [song, trackId, noteId, fingeringPrefs],
  );
  const current = new Set(
    track.notes.filter((n) => data.noteIds.includes(n.id)).map((n) => `${n.string}:${n.fret}`),
  );
  const stringName = (s: number) => midiToName(track.tuning[s]!, { octave: false });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [onClose]);

  const pitches = data.alternatives[0]?.notes.map((n) => midiToName(n.midi)).join(" ") ?? "";

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Alternative positions"
      data-testid="note-alternatives"
      className="absolute z-30 w-64 rounded-md border border-border bg-panel-2 p-2 text-xs shadow-2xl"
      style={{ left: Math.max(4, x - 128), top: y + 12 }}
    >
      <div className="mb-1 flex items-center justify-between">
        <span className="font-semibold">Where else to play {pitches || "this"}</span>
        <button aria-label="Close" className="text-muted hover:text-foreground" onClick={onClose}>
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      {data.reason ? (
        <p className="text-muted">{data.reason}</p>
      ) : data.alternatives.length <= 1 ? (
        <p className="text-muted">This is the only playable position.</p>
      ) : (
        <ul className="flex flex-col gap-0.5">
          {data.alternatives.map((a, i) => {
            const isCurrent = a.notes.every((n) => current.has(`${n.string}:${n.fret}`));
            return (
              <li key={i}>
                <button
                  disabled={isCurrent}
                  data-testid={`alt-${i}`}
                  className="flex w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-panel-3 disabled:cursor-default disabled:bg-accent/10"
                  onClick={() => {
                    setEventPositions(trackId, data.noteIds, a.notes);
                    onClose();
                  }}
                >
                  <span className="flex-1">
                    {a.notes.length === 1 ? (
                      <>
                        {stringName(a.notes[0]!.string)} string, fret {a.notes[0]!.fret - track.capo}
                        {a.notes[0]!.finger !== undefined && (
                          <span className="text-muted"> · finger {FINGER[a.notes[0]!.finger]}</span>
                        )}
                      </>
                    ) : (
                      <span className="font-mono">
                        {[...a.notes]
                          .sort((p, q) => q.string - p.string)
                          .map((n) => `${stringName(n.string)}:${n.fret - track.capo}`)
                          .join(" ")}
                      </span>
                    )}
                  </span>
                  {a.shape && <span className="rounded bg-accent-2/15 px-1 text-[10px] text-accent-2">{a.shape} shape</span>}
                  <span className="text-muted">
                    {isCurrent ? "current" : a.costDelta < 0.05 ? "best" : `+${a.costDelta.toFixed(1)}`}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-1.5 text-[10px] text-muted/80">
        Chords are shown as string:fret. The +cost includes moving to and from the neighbouring notes.
      </p>
    </div>
  );
}
