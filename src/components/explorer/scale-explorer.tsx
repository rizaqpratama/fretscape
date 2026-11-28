"use client";

import { Dumbbell } from "lucide-react";
import { useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tip } from "@/components/ui/tooltip";
import { scaleRunSong } from "@/engine/exercises/scale-run";
import { patternSystems, scaleOnNeck, scalePatterns, type ScaleNote } from "@/engine/theory/scale-patterns";
import { SCALE_TYPES, scaleFormula, scaleType, spellScale } from "@/engine/theory/scales";
import { useExplorerStore, type ExplorerLabels, type FretboardOverlay, type ScaleExerciseOptions } from "@/stores/explorer-store";
import { getController } from "@/stores/player";
import { useProjectStore } from "@/stores/project-store";
import { RootPicker } from "./root-picker";

const GROUPS = [
  { id: "major-minor", label: "Major & minor" },
  { id: "pentatonic", label: "Pentatonic & blues" },
  { id: "mode", label: "Modes" },
] as const;

function toOverlay(primary: readonly ScaleNote[], secondary: readonly ScaleNote[]): FretboardOverlay {
  const conv = (n: ScaleNote, emphasis: "primary" | "secondary") => ({
    string: n.string,
    fret: n.fret,
    midi: n.midi,
    ...(n.finger !== undefined ? { finger: n.finger } : {}),
    root: n.root,
    emphasis,
    label: { finger: n.finger !== undefined ? String(n.finger) : n.fret === 0 ? "0" : n.name, note: n.name, interval: n.label },
  });
  return { kind: "scale", notes: [...primary.map((n) => conv(n, "primary")), ...secondary.map((n) => conv(n, "secondary"))], muted: [] };
}

/** Compact flat neck diagram: the whole scale, the selected pattern highlighted. */
function NeckMap({ all, pattern, strings, frets }: { all: ScaleNote[]; pattern: ScaleNote[] | null; strings: number; frets: number }) {
  const w = 28;
  const h = 13;
  const left = 22;
  const width = left + w * (frets + 0.5);
  const height = h * (strings - 1) + 26;
  const inPattern = new Set(pattern?.map((n) => `${n.string}/${n.fret}`) ?? []);
  const x = (f: number) => (f === 0 ? left - 9 : left + w * (f - 0.5));
  const y = (s: number) => 8 + h * s;
  return (
    <svg width={width} height={height} className="block" role="img" aria-label="Scale on the neck">
      {Array.from({ length: strings }, (_, s) => (
        <line key={s} x1={left} x2={left + w * frets} y1={y(s)} y2={y(s)} stroke="#3a3e45" />
      ))}
      {Array.from({ length: frets + 1 }, (_, f) => (
        <line key={f} x1={left + w * f} x2={left + w * f} y1={y(0)} y2={y(strings - 1)} stroke={f === 0 ? "#cfc8b8" : "#3a3e45"} strokeWidth={f === 0 ? 3 : 1} />
      ))}
      {[3, 5, 7, 9, 12, 15, 17, 19, 21].filter((f) => f <= frets).map((f) => (
        <text key={`n${f}`} x={left + w * (f - 0.5)} y={height - 3} textAnchor="middle" fontSize={9} fill="var(--muted)">
          {f}
        </text>
      ))}
      {all.map((n) => {
        const on = !pattern || inPattern.has(`${n.string}/${n.fret}`);
        return (
          <circle
            key={`${n.string}/${n.fret}`}
            cx={x(n.fret)}
            cy={y(n.string)}
            r={on ? 5 : 3.5}
            fill={n.root ? "var(--accent)" : on ? "var(--foreground)" : "#4a4f57"}
            opacity={on ? 1 : 0.8}
          />
        );
      })}
    </svg>
  );
}

export function ScaleExplorer() {
  const song = useProjectStore((s) => s.song);
  const trackId = useProjectStore((s) => s.settings.selectedTrackId);
  const loadExercise = useProjectStore((s) => s.loadExercise);
  const track = song.tracks.find((t) => t.id === trackId) ?? song.tracks[0]!;
  const { scaleRootPc, scaleId, patternIndex, exercise, labels, setScale, setExercise, setLabels, setOverlay, setPanel } =
    useExplorerStore();
  const scale = scaleType(scaleId);
  const system = patternSystems(scale)[0]!;

  const query = useMemo(
    () => ({ rootPc: scaleRootPc, scale, tuning: track.tuning, fretCount: Math.min(track.fretCount, 22) }),
    [scaleRootPc, scale, track.tuning, track.fretCount],
  );
  const all = useMemo(() => scaleOnNeck(query), [query]);
  const patterns = useMemo(() => (track.tuning.length >= 4 ? scalePatterns(query, system) : []), [query, system, track.tuning.length]);
  const pattern = patterns.find((p) => p.index === patternIndex) ?? null;

  // Publish what the 3D neck shows.
  useEffect(() => {
    if (pattern) {
      const keys = new Set(pattern.notes.map((n) => `${n.string}/${n.fret}`));
      setOverlay(toOverlay(pattern.notes, all.filter((n) => !keys.has(`${n.string}/${n.fret}`))));
    } else {
      setOverlay(toOverlay(all.filter((n) => n.root), all.filter((n) => !n.root)));
    }
  }, [pattern, all, setOverlay]);

  const names = spellScale(scaleRootPc, scale);
  const title = `${names[0]} ${scale.name.toLowerCase()}`;
  const perString = system === "boxes" ? "2 notes per string (box)" : "3 notes per string";

  const practice = () => {
    if (!pattern) return;
    const opts: ScaleExerciseOptions = exercise;
    const song = scaleRunSong(pattern.notes, {
      title: `${title} — position ${pattern.index}`,
      tuning: track.tuning,
      fretCount: track.fretCount,
      ...opts,
    });
    getController().stop();
    loadExercise(song, {
      exerciseKey: `scale-run:${scaleId}:${scaleRootPc}:${pattern.index}`,
      title: song.title,
      params: { kind: "scale-run", scaleId, rootPc: scaleRootPc, pattern: pattern.index, ...opts },
    });
    setPanel("tab");
  };

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="scale-explorer">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-3 py-2">
        <RootPicker value={scaleRootPc} onChange={(pc) => setScale({ scaleRootPc: pc })} testIdPrefix="scale-root" />
        <Select value={scaleId} onValueChange={(id) => setScale({ scaleId: id, patternIndex: 1 })}>
          <SelectTrigger className="h-7 w-48 text-xs" aria-label="Scale" data-testid="scale-select">
            <SelectValue>{scale.name}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {GROUPS.map((g) =>
              SCALE_TYPES.filter((s) => s.group === g.id).map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              )),
            )}
          </SelectContent>
        </Select>
        <ToggleGroup
          type="single"
          value={String(patternIndex)}
          onValueChange={(v) => v && setScale({ patternIndex: Number(v) })}
          aria-label="Position"
        >
          <ToggleGroupItem value="0" data-testid="pattern-0">
            Whole neck
          </ToggleGroupItem>
          {patterns.map((p) => (
            <ToggleGroupItem key={p.index} value={String(p.index)} data-testid={`pattern-${p.index}`} title={`Frets ${p.minFret}–${p.maxFret}`}>
              {p.index}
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
        <div className="flex w-56 shrink-0 flex-col gap-1.5 border-r border-border p-3" data-testid="scale-summary">
          <div className="text-lg font-semibold capitalize leading-tight" data-testid="scale-title">
            {title}
          </div>
          <div className="text-sm" data-testid="scale-notes">
            {names.join(" ")}
          </div>
          <div className="font-mono text-xs text-muted">{scaleFormula(scale).join(" ")}</div>
          <div className="mt-1 text-xs text-muted">
            {pattern ? `Position ${pattern.index} · frets ${pattern.minFret}–${pattern.maxFret} · ${perString}` : "All notes on the neck · roots highlighted"}
          </div>
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-3 overflow-auto p-3">
          <div className="overflow-x-auto" data-testid="neck-map">
            <NeckMap all={all} pattern={pattern?.notes ?? null} strings={track.tuning.length} frets={query.fretCount} />
          </div>

          <div className="flex flex-wrap items-end gap-x-6 gap-y-3 rounded-md border border-border bg-panel-2/50 p-3" data-testid="scale-exercise">
            <div className="flex w-44 flex-col gap-1.5">
              <span className="text-xs font-medium">Tempo: {exercise.bpm} bpm</span>
              <Slider
                aria-label="Exercise tempo"
                min={40}
                max={200}
                step={5}
                value={[exercise.bpm]}
                onValueChange={([v]) => v !== undefined && setExercise({ bpm: v })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium">Notes per beat</span>
              <ToggleGroup
                type="single"
                value={String(exercise.notesPerBeat)}
                onValueChange={(v) => v && setExercise({ notesPerBeat: Number(v) as 2 | 3 | 4 })}
                aria-label="Notes per beat"
              >
                <ToggleGroupItem value="2">8ths</ToggleGroupItem>
                <ToggleGroupItem value="3">Triplets</ToggleGroupItem>
                <ToggleGroupItem value="4">16ths</ToggleGroupItem>
              </ToggleGroup>
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium">Direction</span>
              <ToggleGroup
                type="single"
                value={exercise.direction}
                onValueChange={(v) => v && setExercise({ direction: v as ScaleExerciseOptions["direction"] })}
                aria-label="Direction"
              >
                <ToggleGroupItem value="up-down">Up & down</ToggleGroupItem>
                <ToggleGroupItem value="up">Up</ToggleGroupItem>
                <ToggleGroupItem value="down">Down</ToggleGroupItem>
              </ToggleGroup>
            </div>
            <div className="flex w-32 flex-col gap-1.5">
              <span className="text-xs font-medium">Repeats: {exercise.repeats}</span>
              <Slider
                aria-label="Repeats"
                min={1}
                max={8}
                step={1}
                value={[exercise.repeats]}
                onValueChange={([v]) => v !== undefined && setExercise({ repeats: v })}
              />
            </div>
            <Tip label={pattern ? "Load this run into the player: tab, metronome, loops and speed all work" : "Pick a position first"}>
              <span className="ml-auto">
                <Button variant="accent" size="sm" disabled={!pattern} onClick={practice} data-testid="practice-scale">
                  <Dumbbell /> Practice in player
                </Button>
              </span>
            </Tip>
          </div>
        </div>
      </div>
    </div>
  );
}
