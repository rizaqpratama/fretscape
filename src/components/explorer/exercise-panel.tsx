"use client";

import { Dumbbell, History, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tip } from "@/components/ui/tooltip";
import {
  EXERCISE_INFO,
  EXERCISE_TYPES,
  exerciseCycle,
  exerciseKey,
  exerciseTitle,
  generateExercise,
  tempoRounds,
  type ExerciseParams,
  type ExerciseType,
} from "@/engine/exercises/technique";
import { midiToName } from "@/engine/music/pitch";
import { songEndTick, type Song } from "@/engine/music/schema";
import { TempoMap } from "@/engine/music/tempo-map";
import { sessionTracker } from "@/features/practice/session-tracker";
import { cn, formatTime } from "@/lib/utils";
import { practiceLog, type PracticeSummary } from "@/storage/practice-log";
import { useExplorerStore } from "@/stores/explorer-store";
import { getController } from "@/stores/player";
import { useProjectStore } from "@/stores/project-store";

function Field({ label, children, className }: { label: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <span className="text-xs font-medium">{label}</span>
      {children}
    </div>
  );
}

function usePracticeSummary() {
  const [items, setItems] = useState<PracticeSummary[] | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      practiceLog()
        .summary()
        .then((s) => alive && setItems(s))
        .catch(() => alive && setItems([]));
    void load();
    const off = sessionTracker.onSaved(load);
    return () => {
      alive = false;
      off();
    };
  }, []);
  return items;
}

const isTechnique = (params: Record<string, unknown>): params is ExerciseParams & Record<string, unknown> =>
  typeof params.type === "string" && (EXERCISE_TYPES as readonly string[]).includes(params.type);

export function ExercisePanel() {
  const song = useProjectStore((s) => s.song);
  const trackId = useProjectStore((s) => s.settings.selectedTrackId);
  const loadExercise = useProjectStore((s) => s.loadExercise);
  const track = song.tracks.find((t) => t.id === trackId) ?? song.tracks[0]!;
  const { technique: params, setTechnique, setOverlay, setPanel } = useExplorerStore();
  const summary = usePracticeSummary();
  const inst = useMemo(() => ({ tuning: track.tuning, fretCount: track.fretCount }), [track.tuning, track.fretCount]);
  const n = inst.tuning.length;
  const p = useMemo(() => fitToInstrument(params, n), [params, n]);

  const preview = useMemo(() => {
    try {
      return { cycle: exerciseCycle(p, inst), error: null as string | null, song: generateExercise(p, inst) };
    } catch (e) {
      return { cycle: [], error: e instanceof Error ? e.message : String(e), song: null };
    }
  }, [p, inst]);

  // Show one cycle's positions on the 3D neck.
  useEffect(() => {
    const unique = [...new Map(preview.cycle.map((c) => [`${c.string}/${c.fret}`, c])).values()];
    const notes = unique.map((c, i) => {
        const fingerNote = preview.song?.tracks[0]!.notes.find((x) => x.string === c.string && x.fret === c.fret);
        const finger = c.finger ?? fingerNote?.finger;
        const midi = inst.tuning[c.string]! + c.fret;
        return {
          string: c.string,
          fret: c.fret,
          midi,
          ...(finger !== undefined ? { finger } : {}),
          root: i === 0,
          label: { finger: finger !== undefined ? String(finger) : "0", note: midiToName(midi, { octave: false }), interval: String(c.fret) },
        };
      });
    setOverlay({ kind: "exercise", notes: notes.slice(0, 24), muted: [] });
  }, [preview, inst.tuning, setOverlay]);

  const rounds = tempoRounds(p);
  const duration = preview.song ? songSeconds(preview.song) : 0;

  const start = (params: ExerciseParams) => {
    let s;
    try {
      s = generateExercise(params, inst);
    } catch {
      return;
    }
    getController().stop();
    loadExercise(s, { exerciseKey: exerciseKey(params), title: exerciseTitle(params), params: { ...params } });
    setPanel("tab");
  };

  // With octave: low E and high e are both "E" otherwise.
  const strName = (s: number) => midiToName(inst.tuning[s]!);

  return (
    <div className="flex h-full min-h-0" data-testid="exercise-panel">
      <ul className="flex w-56 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-border p-2" aria-label="Exercise type">
        {EXERCISE_TYPES.map((t) => (
          <li key={t}>
            <button
              onClick={() => setTechnique({ type: t as ExerciseType })}
              aria-pressed={t === p.type}
              data-testid={`exercise-${t}`}
              className={cn(
                "w-full rounded-md px-2 py-1.5 text-left",
                t === p.type ? "bg-accent/15 text-foreground" : "text-muted hover:bg-panel-3 hover:text-foreground",
              )}
            >
              <div className="text-sm font-medium">{EXERCISE_INFO[t].name}</div>
              <div className="text-[11px] leading-snug text-muted">{EXERCISE_INFO[t].trains}</div>
            </button>
          </li>
        ))}
      </ul>

      <div className="flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
        <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
          <Field label="Difficulty">
            <ToggleGroup type="single" value={String(p.difficulty)} onValueChange={(v) => v && setTechnique({ difficulty: Number(v) as 1 | 2 | 3 })}>
              {[1, 2, 3].map((d) => (
                <Tip key={d} label={EXERCISE_INFO[p.type].levels[d - 1]}>
                  <ToggleGroupItem value={String(d)} data-testid={`difficulty-${d}`}>
                    {"●".repeat(d)}
                    {"○".repeat(3 - d)}
                  </ToggleGroupItem>
                </Tip>
              ))}
            </ToggleGroup>
          </Field>
          <Field label="Notes per beat">
            <ToggleGroup type="single" value={String(p.notesPerBeat)} onValueChange={(v) => v && setTechnique({ notesPerBeat: Number(v) as 2 | 3 | 4 })}>
              <ToggleGroupItem value="2">8ths</ToggleGroupItem>
              <ToggleGroupItem value="3">Triplets</ToggleGroupItem>
              <ToggleGroupItem value="4">16ths</ToggleGroupItem>
            </ToggleGroup>
          </Field>
          <Field label={`Start fret: ${p.startFret}`} className="w-36">
            <Slider aria-label="Start fret" min={1} max={15} step={1} value={[p.startFret]} onValueChange={([v]) => v !== undefined && setTechnique({ startFret: v })} />
          </Field>
          <Field label={`Strings: ${strName(p.lowString)} → ${strName(p.highString)}`} className="w-40">
            <Slider
              aria-label="String range"
              min={0}
              max={n - 1}
              step={1}
              minStepsBetweenThumbs={1}
              // Displayed low (bass) on the left: invert indices.
              value={[n - 1 - p.lowString, n - 1 - p.highString]}
              onValueChange={([a, b]) => a !== undefined && b !== undefined && setTechnique({ lowString: n - 1 - a, highString: n - 1 - b })}
            />
          </Field>
          <Field label={`Repetitions per tempo: ${p.repetitions}`} className="w-40">
            <Slider aria-label="Repetitions" min={1} max={8} step={1} value={[p.repetitions]} onValueChange={([v]) => v !== undefined && setTechnique({ repetitions: v })} />
          </Field>
        </div>

        <div className="flex flex-wrap items-end gap-x-6 gap-y-3 rounded-md border border-border bg-panel-2/50 p-3">
          <Field label={`Start tempo: ${p.startBpm} bpm`} className="w-44">
            <Slider
              aria-label="Start tempo"
              min={30}
              max={240}
              step={5}
              value={[p.startBpm]}
              onValueChange={([v]) => v !== undefined && setTechnique({ startBpm: v, targetBpm: Math.max(v, p.targetBpm) })}
            />
          </Field>
          <Field label={`Target tempo: ${p.targetBpm} bpm`} className="w-44">
            <Slider
              aria-label="Target tempo"
              min={30}
              max={240}
              step={5}
              value={[p.targetBpm]}
              onValueChange={([v]) => v !== undefined && setTechnique({ targetBpm: v, startBpm: Math.min(v, p.startBpm) })}
            />
          </Field>
          <Field label="Step">
            <ToggleGroup type="single" value={String(p.bpmStep)} onValueChange={(v) => v && setTechnique({ bpmStep: Number(v) })}>
              {[2, 5, 10].map((s) => (
                <ToggleGroupItem key={s} value={String(s)}>
                  +{s}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </Field>
          <div className="flex flex-col gap-1 text-xs text-muted" data-testid="exercise-summary">
            <span>
              {rounds.length === 1 ? `${rounds[0]} bpm, no progression` : `${rounds.length} tempo rounds: ${rounds[0]} → ${rounds[rounds.length - 1]} bpm`}
            </span>
            <span>
              {preview.cycle.length} notes per cycle · about {formatTime(duration).replace(/\.\d$/, "")}
            </span>
          </div>
          <span className="ml-auto">
            <Button variant="accent" size="sm" disabled={!!preview.error} onClick={() => start(p)} data-testid="start-exercise">
              <Dumbbell /> Start practice
            </Button>
          </span>
        </div>
        {preview.error && (
          <p className="text-sm text-danger" role="alert">
            {preview.error}
          </p>
        )}
        <p className="text-xs text-muted">
          <span className="font-medium text-foreground">{exerciseTitle(p)}.</span> Each tempo round starts on a new bar; the
          metronome and a count-in are switched on. The neck shows one cycle&apos;s positions.
        </p>
      </div>

      <div className="flex w-72 shrink-0 flex-col border-l border-border" data-testid="practice-log">
        <div className="flex items-center gap-2 px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-muted">
          <History className="h-3.5 w-3.5" /> Practice log
        </div>
        <ul className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-2 pb-2">
          {summary === null && <li className="px-1 text-xs text-muted">Loading…</li>}
          {summary?.length === 0 && (
            <li className="px-1 text-xs text-muted">No sessions yet. Practice sessions longer than 5 seconds are recorded here.</li>
          )}
          {summary?.map((s) => (
            <li key={s.exerciseKey} className="rounded-md border border-border px-2 py-1.5" data-testid="practice-entry">
              <div className="truncate text-xs font-medium">{s.title}</div>
              <div className="text-[11px] text-muted">
                {s.sessions} session{s.sessions === 1 ? "" : "s"} · {Math.max(1, Math.round(s.seconds / 60))} min · up to {s.bestBpm} bpm
                {s.bestScore !== undefined && ` · best score ${s.bestScore}`}
              </div>
              {isTechnique(s.params) && (
                <Tip label={`Same exercise, starting at the highest tempo you played (${s.bestBpm} bpm)`}>
                  <button
                    className="mt-1 flex items-center gap-1 text-[11px] text-accent hover:underline"
                    onClick={() => {
                      const prev = s.params as unknown as ExerciseParams;
                      const startBpm = Math.max(30, Math.min(240, Math.round(s.bestBpm / 5) * 5));
                      const next = { ...prev, startBpm, targetBpm: Math.max(startBpm, prev.targetBpm, startBpm + 10) };
                      setTechnique(next);
                      start(next);
                    }}
                  >
                    <RotateCcw className="h-3 w-3" /> Continue from {Math.round(s.bestBpm / 5) * 5} bpm
                  </button>
                </Tip>
              )}
            </li>
          ))}
        </ul>
        <p className="border-t border-border px-3 py-2 text-[10px] leading-snug text-muted/80">
          &ldquo;Up to&rdquo; is the highest tempo you played, not a judgement of accuracy (that needs audio input, planned for
          Phase 3).
        </p>
      </div>
    </div>
  );
}

/** Keep the string range valid for the current instrument (e.g. a 4-string bass track). */
function fitToInstrument(params: ExerciseParams, strings: number): ExerciseParams {
  const highString = Math.min(params.highString, strings - 1);
  const lowString = Math.min(Math.max(params.lowString, highString + 1), strings - 1);
  return { ...params, highString, lowString };
}

function songSeconds(song: Song): number {
  return new TempoMap(song.tempoMap, song.ticksPerQuarterNote).tickToSeconds(songEndTick(song));
}
