import { buildMeasures } from "../music/measures";
import { SCHEMA_VERSION, SongSchema, type NoteEvent, type Song } from "../music/schema";
import type { ScaleNote } from "../theory/scale-patterns";

export type RunDirection = "up-down" | "up" | "down";

export interface ScaleRunOptions {
  title: string;
  tuning: readonly number[];
  fretCount: number;
  bpm: number;
  /** 2 = eighth notes, 3 = triplets, 4 = sixteenths. */
  notesPerBeat: 2 | 3 | 4;
  direction: RunDirection;
  repeats: number;
}

const PPQ = 960;

/**
 * Turn a scale pattern into an ordinary Song: alternate picking, fingers from the pattern,
 * the last note held to the end of its measure. Generated exercises use the same model as
 * imported songs, so looping, speed, metronome and the synced tab all just work.
 */
export function scaleRunSong(pattern: readonly ScaleNote[], opts: ScaleRunOptions): Song {
  if (pattern.length < 2) throw new Error("A scale run needs at least two notes");
  const up = [...pattern];
  const down = [...pattern].reverse();
  let once: ScaleNote[];
  if (opts.direction === "up") once = up;
  else if (opts.direction === "down") once = down;
  else once = [...up, ...down.slice(1, -1)];
  const reps = Math.max(1, Math.min(16, Math.round(opts.repeats)));
  const sequence = Array.from({ length: reps }, () => once).flat();
  // An up-and-down run returns to its first note; one-way runs end on their last note (held).
  if (opts.direction === "up-down") sequence.push(up[0]!);

  const step = PPQ / opts.notesPerBeat;
  const measureTicks = 4 * PPQ;
  const lastStart = (sequence.length - 1) * step;
  const measureCount = Math.floor(lastStart / measureTicks) + 1;
  const end = measureCount * measureTicks;

  const notes: NoteEvent[] = sequence.map((n, i) => {
    const startTick = i * step;
    const isLast = i === sequence.length - 1;
    return {
      id: `ex-n${i}`,
      trackId: "exercise",
      string: n.string,
      fret: n.fret,
      midiNote: n.midi,
      startTick,
      durationTicks: isLast ? Math.max(PPQ, end - startTick) : step,
      velocity: i % opts.notesPerBeat === 0 ? 0.85 : 0.7,
      techniques: [],
      pickingDirection: i % 2 === 0 ? "down" : "up",
      ...(n.finger !== undefined ? { finger: n.finger } : {}),
      ...(opts.notesPerBeat === 3 ? { tuplet: { numerator: 3, denominator: 2 } } : {}),
    };
  });
  const timeSignatures = [{ tick: 0, numerator: 4, denominator: 4 }];
  const finalEnd = Math.max(end, notes[notes.length - 1]!.startTick + notes[notes.length - 1]!.durationTicks);
  const song: Song = {
    schemaVersion: SCHEMA_VERSION,
    id: `exercise-${Date.now().toString(36)}`,
    title: opts.title,
    source: { format: "generated" },
    ticksPerQuarterNote: PPQ,
    tempoMap: [{ tick: 0, bpm: opts.bpm }],
    timeSignatures,
    measures: buildMeasures(timeSignatures, Math.ceil(finalEnd / measureTicks), PPQ),
    tracks: [
      {
        id: "exercise",
        name: "Exercise",
        instrument: "guitar",
        tuning: [...opts.tuning],
        capo: 0,
        fretCount: opts.fretCount,
        notes,
      },
    ],
  };
  return SongSchema.parse(song);
}
