import { applyFingering } from "../fingering/track";
import { buildMeasures } from "../music/measures";
import { pitchClass } from "../music/pitch";
import { SCHEMA_VERSION, SongSchema, type GuitarTechnique, type NoteEvent, type Song } from "../music/schema";
import { chordQuality } from "../theory/chords";
import { findChordVoicings } from "../theory/chord-voicings";
import { scalePatterns } from "../theory/scale-patterns";
import { scaleType } from "../theory/scales";

/**
 * Technique exercise generator. Every exercise is an ordinary Song: one "cycle" of notes is
 * repeated to fill whole measures, and automatic BPM progression is written into the tempo map
 * as consecutive rounds (start, start + step, … target). Nothing happens at runtime, so the
 * single-clock transport, tab, loops and seek work unchanged.
 */

export const EXERCISE_TYPES = [
  "alternate-picking",
  "chromatic",
  "finger-independence",
  "string-skipping",
  "legato",
  "pentatonic-runs",
  "sweep-picking",
] as const;
export type ExerciseType = (typeof EXERCISE_TYPES)[number];

export interface ExerciseInfo {
  type: ExerciseType;
  name: string;
  trains: string;
  levels: [string, string, string];
}

export const EXERCISE_INFO: Record<ExerciseType, ExerciseInfo> = {
  "alternate-picking": {
    type: "alternate-picking",
    name: "Alternate picking",
    trains: "Strict down-up picking, clean string changes.",
    levels: ["4 repeated notes per string", "2-string zig-zag", "3-notes-per-string scale run"],
  },
  chromatic: {
    type: "chromatic",
    name: "Chromatic",
    trains: "One finger per fret, synchronising both hands.",
    levels: ["1-2-3-4", "1-3-2-4", "1-4-2-3"],
  },
  "finger-independence": {
    type: "finger-independence",
    name: "Finger independence",
    trains: "Fingers moving independently across two strings (the 'spider').",
    levels: ["1-3 / 2-4, adjacent strings", "1-3 / 2-4, skipping a string", "1-4 / 2-3, adjacent strings"],
  },
  "string-skipping": {
    type: "string-skipping",
    name: "String skipping",
    trains: "Accurate picking across non-adjacent strings.",
    levels: ["skip one string", "skip two strings", "octave zig-zag"],
  },
  legato: {
    type: "legato",
    name: "Legato",
    trains: "Hammer-ons and pull-offs: pick only the first note on each string.",
    levels: ["pick-hammer-pull trill", "3 notes per string, ascending", "3 notes per string, up and down"],
  },
  "pentatonic-runs": {
    type: "pentatonic-runs",
    name: "Pentatonic runs",
    trains: "The minor pentatonic box, straight and in sequences.",
    levels: ["straight up and down", "groups of 3", "groups of 4"],
  },
  "sweep-picking": {
    type: "sweep-picking",
    name: "Sweep picking",
    trains: "One continuous pick stroke across strings, one note per string.",
    levels: ["3-string minor triad", "4-string minor arpeggio", "5-string minor arpeggio"],
  },
};

export interface ExerciseParams {
  type: ExerciseType;
  difficulty: 1 | 2 | 3;
  startBpm: number;
  /** ≤ startBpm: no progression. */
  targetBpm: number;
  bpmStep: number;
  /** 2 = 8ths, 3 = triplets, 4 = 16ths. */
  notesPerBeat: 2 | 3 | 4;
  /** How many times the cycle is played at each tempo. */
  repetitions: number;
  startFret: number;
  /** Inclusive string range (0 = highest string). */
  highString: number;
  lowString: number;
}

export interface ExerciseInstrument {
  tuning: readonly number[];
  fretCount: number;
}

export const DEFAULT_EXERCISE: ExerciseParams = {
  type: "chromatic",
  difficulty: 1,
  startBpm: 70,
  targetBpm: 90,
  bpmStep: 5,
  notesPerBeat: 2,
  repetitions: 2,
  startFret: 5,
  highString: 0,
  lowString: 5,
};

interface PatternNote {
  string: number;
  fret: number;
  techniques?: GuitarTechnique[];
  pick?: "down" | "up";
  finger?: number;
}

const PPQ = 960;

export function exerciseKey(p: ExerciseParams): string {
  return `${p.type}:${p.difficulty}:${p.startFret}:${p.highString}-${p.lowString}`;
}

export function exerciseTitle(p: ExerciseParams): string {
  const info = EXERCISE_INFO[p.type];
  return `${info.name} — ${info.levels[p.difficulty - 1]}`;
}

/** Tempo rounds: [start, start + step, …, target]. */
export function tempoRounds(p: ExerciseParams): number[] {
  if (p.targetBpm <= p.startBpm || p.bpmStep <= 0) return [p.startBpm];
  const out: number[] = [];
  for (let b = p.startBpm; b < p.targetBpm; b += p.bpmStep) out.push(b);
  out.push(p.targetBpm);
  return out.slice(0, 40);
}

/** Strings in range, from low (bass) to high. */
function stringsLowToHigh(p: ExerciseParams): number[] {
  const out: number[] = [];
  for (let s = Math.max(p.lowString, p.highString); s >= Math.min(p.lowString, p.highString); s--) out.push(s);
  return out;
}

/** One cycle of the exercise. Exported for previews and tests. */
export function exerciseCycle(p: ExerciseParams, inst: ExerciseInstrument): PatternNote[] {
  const strings = stringsLowToHigh(p);
  const f = p.startFret;
  const lohi = (notes: PatternNote[]) => [...notes, ...[...notes].reverse().slice(1, -1)];

  switch (p.type) {
    case "chromatic": {
      const order = [
        [0, 1, 2, 3],
        [0, 2, 1, 3],
        [0, 3, 1, 2],
      ][p.difficulty - 1]!;
      const up = strings.flatMap((s) => order.map((o) => ({ string: s, fret: f + o, finger: o + 1 })));
      // Come back down with the mirrored finger order on each string.
      const down = [...strings].reverse().flatMap((s) => [...order].reverse().map((o) => ({ string: s, fret: f + o, finger: o + 1 })));
      return [...up, ...down];
    }
    case "finger-independence": {
      const gap = p.difficulty === 2 ? 2 : 1;
      const pairs = p.difficulty === 3 ? [[0, 3], [1, 2]] : [[0, 2], [1, 3]];
      const out: PatternNote[] = [];
      for (let i = 0; i + gap < strings.length; i++) {
        const lo = strings[i]!;
        const hi = strings[i + gap]!;
        for (const [a, b] of pairs) {
          out.push({ string: lo, fret: f + a!, finger: a! + 1 }, { string: hi, fret: f + b!, finger: b! + 1 });
        }
      }
      return out.length ? out : [{ string: strings[0]!, fret: f, finger: 1 }, { string: strings[0]!, fret: f + 2, finger: 3 }];
    }
    case "alternate-picking": {
      if (p.difficulty === 1) return lohi(strings.map((s) => ({ string: s, fret: f }))).flatMap((n) => [n, n, n, n]);
      if (p.difficulty === 2) {
        const out: PatternNote[] = [];
        for (let i = 0; i + 1 < strings.length; i++) {
          const a = strings[i]!;
          const b = strings[i + 1]!;
          out.push({ string: a, fret: f }, { string: b, fret: f }, { string: a, fret: f + 2 }, { string: b, fret: f + 2 });
        }
        return out;
      }
      return lohi(threeNps(p, inst));
    }
    case "string-skipping": {
      const skip = p.difficulty === 2 ? 3 : 2;
      const out: PatternNote[] = [];
      for (let i = 0; i + skip < strings.length; i++) {
        const lo = strings[i]!;
        const hi = strings[i + skip]!;
        if (p.difficulty === 3) {
          // Octave shapes: low string fret f, two strings up fret f + 2 (f + 3 across the B string).
          const octave = inst.tuning[hi]! - inst.tuning[lo]! === 10 ? f + 2 : f + 3;
          out.push({ string: lo, fret: f }, { string: hi, fret: octave }, { string: lo, fret: f + 2 }, { string: hi, fret: octave + 2 });
        } else {
          out.push({ string: lo, fret: f }, { string: hi, fret: f + 2 }, { string: lo, fret: f + 2 }, { string: hi, fret: f });
        }
      }
      return out.length ? out : [{ string: strings[0]!, fret: f }, { string: strings[strings.length - 1]!, fret: f + 2 }];
    }
    case "legato": {
      const ho = (): GuitarTechnique[] => [{ type: "hammer-on" }];
      const po = (): GuitarTechnique[] => [{ type: "pull-off" }];
      if (p.difficulty === 1) {
        return strings.flatMap((s) => [
          { string: s, fret: f },
          { string: s, fret: f + 2, techniques: ho() },
          { string: s, fret: f, techniques: po() },
          { string: s, fret: f + 2, techniques: ho() },
        ]);
      }
      const run = threeNps(p, inst);
      const byString = strings.map((s) => run.filter((n) => n.string === s));
      const up = byString.flatMap((ns) => ns.map((n, i) => ({ ...n, ...(i > 0 ? { techniques: ho() } : {}) })));
      if (p.difficulty === 2) return up;
      const down = [...byString].reverse().flatMap((ns) => [...ns].reverse().map((n, i) => ({ ...n, ...(i > 0 ? { techniques: po() } : {}) })));
      return [...up, ...down];
    }
    case "pentatonic-runs": {
      const rootPc = pitchClass(inst.tuning[inst.tuning.length - 1]! + f);
      const box = scalePatterns(
        { rootPc, scale: scaleType("minor-pentatonic"), tuning: inst.tuning, fretCount: inst.fretCount },
        "boxes",
      )[0];
      if (!box) return [{ string: strings[0]!, fret: f }];
      const inRange = new Set(strings);
      const notes = box.notes.filter((n) => inRange.has(n.string)).map((n) => ({ string: n.string, fret: n.fret }));
      if (p.difficulty === 1) return lohi(notes);
      const g = p.difficulty === 2 ? 3 : 4;
      const up: PatternNote[] = [];
      for (let i = 0; i + g <= notes.length; i++) up.push(...notes.slice(i, i + g));
      const rev = [...notes].reverse();
      const down: PatternNote[] = [];
      for (let i = 0; i + g <= rev.length; i++) down.push(...rev.slice(i, i + g));
      return [...up, ...down];
    }
    case "sweep-picking": {
      const count = p.difficulty + 2;
      const top = strings.slice(-count); // the highest `count` strings in range
      const want = new Set(top);
      const rootPc = pitchClass(inst.tuning[top[0]!]! + f);
      const voicings = findChordVoicings({
        rootPc,
        quality: chordQuality("min"),
        tuning: inst.tuning,
        fretCount: inst.fretCount,
        limit: 2000,
        keepPartials: true, // sweeps want small triads, which the chord library hides
      }).filter((v) => v.notes.length === count && v.notes.every((n) => want.has(n.string)) && v.notes.every((n) => n.fret > 0));
      // Closest to the start fret, and ascending in pitch across the strings.
      voicings.sort((a, b) => Math.abs(a.position - f) - Math.abs(b.position - f) || a.difficulty - b.difficulty);
      const v = voicings[0];
      if (!v) return [{ string: top[0]!, fret: f }];
      const notes = [...v.notes].sort((a, b) => a.midi - b.midi).map((n) => ({ string: n.string, fret: n.fret }));
      const upSweep = notes.map((n) => ({ ...n, pick: "down" as const }));
      const downSweep = [...notes].reverse().slice(1, -1).map((n) => ({ ...n, pick: "up" as const }));
      return [...upSweep, ...downSweep];
    }
  }
}

/** A 3-notes-per-string major-scale run starting on the lowest string in range at the start fret. */
function threeNps(p: ExerciseParams, inst: ExerciseInstrument): PatternNote[] {
  const strings = stringsLowToHigh(p);
  const low = strings[0]!;
  const rootPc = pitchClass(inst.tuning[low]! + p.startFret);
  const scale = scaleType("major");
  const pcs = new Set(scale.tones.map(([i]) => pitchClass(rootPc + i)));
  const out: PatternNote[] = [];
  let pitch = inst.tuning[low]! + p.startFret;
  for (const s of strings) {
    let count = 0;
    while (count < 3) {
      if (pcs.has(pitchClass(pitch)) && pitch >= inst.tuning[s]!) {
        out.push({ string: s, fret: pitch - inst.tuning[s]! });
        count++;
      }
      pitch++;
    }
  }
  return out;
}

/** Build the practice Song for an exercise. */
export function generateExercise(p: ExerciseParams, inst: ExerciseInstrument): Song {
  const cycle = exerciseCycle(p, inst);
  for (const n of cycle) {
    if (n.string < 0 || n.string >= inst.tuning.length) throw new Error("String out of range");
    if (n.fret < 0 || n.fret > inst.fretCount) {
      throw new Error(`This exercise does not fit at fret ${p.startFret}: it needs fret ${n.fret}. Try a lower start fret.`);
    }
  }
  const step = PPQ / p.notesPerBeat;
  const measure = 4 * PPQ;
  const rounds = tempoRounds(p);
  const reps = Math.max(1, Math.min(16, Math.round(p.repetitions)));

  const notes: NoteEvent[] = [];
  const tempoMap: Song["tempoMap"] = [];
  let tick = 0;
  let id = 0;
  for (const bpm of rounds) {
    tempoMap.push({ tick, bpm });
    for (let r = 0; r < reps; r++) {
      cycle.forEach((n, i) => {
        const picked = !n.techniques?.some((t) => t.type === "hammer-on" || t.type === "pull-off");
        notes.push({
          id: `ex-n${id++}`,
          trackId: "exercise",
          string: n.string,
          fret: n.fret,
          midiNote: inst.tuning[n.string]! + n.fret,
          startTick: tick,
          durationTicks: step,
          velocity: tick % PPQ === 0 ? 0.85 : 0.7, // accent notes on the beat
          techniques: n.techniques ? n.techniques.map((t) => ({ ...t })) : [],
          ...(n.finger !== undefined && n.fret > 0 ? { finger: n.finger } : {}),
          ...(picked ? { pickingDirection: n.pick ?? (i % 2 === 0 ? "down" : "up") } : {}),
          ...(p.notesPerBeat === 3 ? { tuplet: { numerator: 3, denominator: 2 } } : {}),
        });
        tick += step;
      });
    }
    // Each tempo round starts on a fresh measure; the gap is a rest to reset.
    tick = Math.ceil(tick / measure) * measure;
    if (tick === 0) tick = measure;
  }
  const timeSignatures = [{ tick: 0, numerator: 4, denominator: 4 }];
  const song: Song = {
    schemaVersion: SCHEMA_VERSION,
    id: `exercise-${exerciseKey(p)}`,
    title: rounds.length > 1 ? `${exerciseTitle(p)} (${rounds[0]}→${rounds[rounds.length - 1]} bpm)` : exerciseTitle(p),
    source: { format: "generated" },
    ticksPerQuarterNote: PPQ,
    tempoMap: dedupeTempo(tempoMap),
    timeSignatures,
    measures: buildMeasures(timeSignatures, Math.max(1, tick / measure), PPQ),
    tracks: [
      {
        id: "exercise",
        name: "Exercise",
        instrument: "guitar",
        tuning: [...inst.tuning],
        capo: 0,
        fretCount: inst.fretCount,
        notes,
      },
    ],
  };
  // Fingers from the fingering engine where the pattern does not prescribe them.
  const missing = notes.some((n) => n.finger === undefined && n.fret > 0);
  const fingered = missing ? { ...song, tracks: [applyFingering(song, "exercise", "fingers-only").track] } : song;
  return SongSchema.parse(fingered);
}

function dedupeTempo(map: Song["tempoMap"]): Song["tempoMap"] {
  return map.filter((t, i) => i === 0 || t.bpm !== map[i - 1]!.bpm);
}
