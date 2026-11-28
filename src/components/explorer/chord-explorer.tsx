"use client";

import { Volume2 } from "lucide-react";
import { useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { midiToName } from "@/engine/music/pitch";
import {
  CHORD_QUALITIES,
  chordQuality,
  chordSymbol,
  intervalLabel,
  INVERSION_LABEL,
  rootName,
  spellChordTone,
  type Inversion,
} from "@/engine/theory/chords";
import { findChordVoicings, type ChordVoicing } from "@/engine/theory/chord-voicings";
import { cn } from "@/lib/utils";
import { useExplorerStore, type ExplorerLabels, type FretboardOverlay } from "@/stores/explorer-store";
import { getController } from "@/stores/player";
import { useProjectStore } from "@/stores/project-store";
import { ChordDiagram } from "./chord-diagram";

const GROUPS: { id: string; label: string }[] = [
  { id: "triad", label: "Triads" },
  { id: "seventh", label: "Sevenths" },
  { id: "suspended", label: "Suspended" },
  { id: "extended", label: "6ths & 9ths" },
  { id: "power", label: "Power" },
];
const INVERSIONS: (Inversion | "all")[] = ["all", "root", "first", "second", "third"];

function overlayFor(v: ChordVoicing, rootPc: number, qualityId: string): FretboardOverlay {
  const q = chordQuality(qualityId);
  return {
    kind: "chord",
    notes: v.notes.map((n) => ({
      string: n.string,
      fret: n.fret,
      midi: n.midi,
      ...(n.finger !== undefined ? { finger: n.finger } : {}),
      root: n.interval === 0,
      label: {
        finger: n.finger !== undefined ? String(n.finger) : "0",
        note: spellChordTone(rootPc, n.interval, q),
        interval: intervalLabel(n.interval, q),
      },
    })),
    muted: v.frets.flatMap((f, s) => (f === null ? [s] : [])),
    ...(v.barre ? { barre: v.barre } : {}),
  };
}

export function ChordExplorer() {
  const song = useProjectStore((s) => s.song);
  const trackId = useProjectStore((s) => s.settings.selectedTrackId);
  const track = song.tracks.find((t) => t.id === trackId) ?? song.tracks[0]!;
  const { rootPc, qualityId, inversion, labels, selectedId, setChord, setLabels, select } = useExplorerStore();
  const quality = chordQuality(qualityId);

  const voicings = useMemo(
    () => findChordVoicings({ rootPc, quality, tuning: track.tuning, fretCount: track.fretCount, limit: 48 }),
    [rootPc, quality, track.tuning, track.fretCount],
  );
  const shown = inversion === "all" ? voicings : voicings.filter((v) => v.inversion === inversion);
  const counts = useMemo(() => {
    const c: Partial<Record<Inversion | "all", number>> = { all: voicings.length };
    for (const v of voicings) c[v.inversion] = (c[v.inversion] ?? 0) + 1;
    return c;
  }, [voicings]);

  const choose = (v: ChordVoicing, strum = true) => {
    select(v.id, overlayFor(v, rootPc, qualityId));
    if (strum) void getController().previewChord(v.notes);
  };

  // Show the easiest voicing on the neck when the chord changes (without making a sound).
  useEffect(() => {
    if (selectedId === null && shown[0]) select(shown[0].id, overlayFor(shown[0], rootPc, qualityId));
  }, [selectedId, shown, rootPc, qualityId, select]);

  const selected = shown.find((v) => v.id === selectedId) ?? null;
  const tones = quality.intervals.map((i) => spellChordTone(rootPc, i, quality)).join(" · ");

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="chord-explorer">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-3 py-2">
        <div className="flex items-center gap-0.5" role="radiogroup" aria-label="Root">
          {Array.from({ length: 12 }, (_, pc) => (
            <button
              key={pc}
              role="radio"
              aria-checked={pc === rootPc}
              data-testid={`root-${rootName(pc)}`}
              onClick={() => setChord({ rootPc: pc })}
              className={cn(
                "h-7 min-w-8 rounded px-1.5 text-xs font-semibold transition-colors",
                pc === rootPc ? "bg-accent text-accent-foreground" : "bg-panel-2 text-muted hover:text-foreground",
              )}
            >
              {rootName(pc)}
            </button>
          ))}
        </div>
        <Select value={qualityId} onValueChange={(id) => setChord({ qualityId: id })}>
          <SelectTrigger className="h-7 w-44 text-xs" aria-label="Chord quality" data-testid="quality-select">
            <SelectValue>{quality.name}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {GROUPS.map((g) =>
              CHORD_QUALITIES.filter((q) => q.group === g.id).map((q) => (
                <SelectItem key={q.id} value={q.id}>
                  {q.name} <span className="text-muted">({rootName(rootPc)}{q.symbol})</span>
                </SelectItem>
              )),
            )}
          </SelectContent>
        </Select>
        <ToggleGroup
          type="single"
          value={inversion}
          onValueChange={(v) => v && setChord({ inversion: v as Inversion | "all" })}
          aria-label="Inversion"
        >
          {INVERSIONS.map((inv) => (
            <ToggleGroupItem key={inv} value={inv} disabled={inv !== "all" && !counts[inv]} data-testid={`inv-${inv}`}>
              {inv === "all" ? "All" : INVERSION_LABEL[inv].replace(" inversion", "").replace("Root position", "Root")}
              <span className="text-[10px] text-muted">{counts[inv] ?? 0}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="ml-auto flex items-center gap-2">
          <span className="text-xs text-muted">Neck labels</span>
          <ToggleGroup type="single" value={labels} onValueChange={(v) => v && setLabels(v as ExplorerLabels)} aria-label="Neck labels">
            <ToggleGroupItem value="finger">Fingers</ToggleGroupItem>
            <ToggleGroupItem value="note">Notes</ToggleGroupItem>
            <ToggleGroupItem value="interval">Intervals</ToggleGroupItem>
          </ToggleGroup>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        <div className="flex w-56 shrink-0 flex-col gap-2 border-r border-border p-3" data-testid="chord-summary">
          <div className="text-2xl font-semibold" data-testid="chord-symbol">
            {selected?.symbol ?? chordSymbol(rootPc, quality)}
          </div>
          <div className="text-xs text-muted">
            {quality.name} · {tones}
          </div>
          {selected && (
            <>
              <div className="text-xs">
                {selected.shape ?? `Position ${selected.position}`} · {INVERSION_LABEL[selected.inversion]}
              </div>
              <div className="font-mono text-xs text-muted">
                {[...selected.frets].reverse().map((f) => (f === null ? "x" : f)).join(" ")}
              </div>
              <div className="text-xs text-muted">
                Bass {midiToName(selected.notes[selected.notes.length - 1]!.midi)}
                {selected.barre && ` · barre at fret ${selected.barre.fret}`}
              </div>
              <Button size="sm" variant="accent" className="mt-1" onClick={() => choose(selected)} data-testid="strum">
                <Volume2 /> Strum
              </Button>
            </>
          )}
          {track.tuning.length !== 6 && (
            <p className="text-[11px] text-muted">Using “{track.name}” tuning. Shape names apply to standard 6-string tuning.</p>
          )}
        </div>
        <ul className="grid min-h-0 flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-2 overflow-y-auto p-3" data-testid="voicing-list">
          {shown.length === 0 && <li className="col-span-full text-sm text-muted">No playable voicings with this filter.</li>}
          {shown.map((v, i) => (
            <li key={v.id}>
              <button
                onClick={() => choose(v)}
                data-testid={`voicing-${i}`}
                aria-pressed={v.id === selectedId}
                className={cn(
                  "flex w-full flex-col items-center gap-1 rounded-md border px-1 pb-1.5 pt-2 text-center transition-colors",
                  v.id === selectedId ? "border-accent bg-accent/10" : "border-border bg-panel-2/50 hover:bg-panel-3",
                )}
                title={`${v.symbol} — ${v.shape ?? `position ${v.position}`} — ${INVERSION_LABEL[v.inversion]}`}
              >
                <ChordDiagram voicing={v} />
                <span className="text-xs font-medium">{v.symbol}</span>
                <span className="line-clamp-1 text-[10px] text-muted">{v.shape ?? `pos. ${v.position}`}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
