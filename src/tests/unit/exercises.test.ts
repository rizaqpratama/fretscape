import { describe, expect, it } from "vitest";
import {
  DEFAULT_EXERCISE,
  EXERCISE_TYPES,
  exerciseCycle,
  generateExercise,
  tempoRounds,
  type ExerciseParams,
} from "@/engine/exercises/technique";
import { STANDARD_TUNING } from "@/engine/fretboard/tuning";
import { SongSchema } from "@/engine/music/schema";
import { compileTimeline } from "@/engine/playback/timeline";

const GTR = { tuning: STANDARD_TUNING, fretCount: 22 };
const p = (patch: Partial<ExerciseParams>): ExerciseParams => ({ ...DEFAULT_EXERCISE, ...patch });
const cell = (n: { string: number; fret: number }) => `${n.string}/${n.fret}`;

describe("tempo progression", () => {
  it("builds rounds from start to target, inclusive", () => {
    expect(tempoRounds(p({ startBpm: 60, targetBpm: 80, bpmStep: 5 }))).toEqual([60, 65, 70, 75, 80]);
    expect(tempoRounds(p({ startBpm: 60, targetBpm: 72, bpmStep: 5 }))).toEqual([60, 65, 70, 72]);
    expect(tempoRounds(p({ startBpm: 90, targetBpm: 80 }))).toEqual([90]);
  });

  it("writes each round into the tempo map, starting on a fresh measure", () => {
    const song = generateExercise(p({ startBpm: 60, targetBpm: 70, bpmStep: 5, repetitions: 1 }), GTR);
    expect(song.tempoMap.map((t) => t.bpm)).toEqual([60, 65, 70]);
    for (const t of song.tempoMap) expect(t.tick % 3840).toBe(0);
    const tl = compileTimeline(song);
    // Later rounds are faster: the same cycle takes less time.
    const roundLen = (i: number) => tl.tempoMap.tickToSeconds(song.tempoMap[i + 1]?.tick ?? tl.endTick) - tl.tempoMap.tickToSeconds(song.tempoMap[i]!.tick);
    expect(roundLen(1)).toBeLessThan(roundLen(0));
  });
});

describe("exercise patterns", () => {
  it("chromatic 1-2-3-4 goes up across the strings with one finger per fret, then back", () => {
    const c = exerciseCycle(p({ type: "chromatic", difficulty: 1, startFret: 5 }), GTR);
    expect(c.slice(0, 5).map(cell)).toEqual(["5/5", "5/6", "5/7", "5/8", "4/5"]);
    expect(c.slice(0, 4).map((n) => n.finger)).toEqual([1, 2, 3, 4]);
    expect(c).toHaveLength(48);
    expect(cell(c[24]!)).toBe("0/8"); // descent starts with the pinky on the high e
  });

  it("chromatic permutations follow the chosen finger order", () => {
    expect(exerciseCycle(p({ type: "chromatic", difficulty: 2 }), GTR).slice(0, 4).map((n) => n.finger)).toEqual([1, 3, 2, 4]);
    expect(exerciseCycle(p({ type: "chromatic", difficulty: 3 }), GTR).slice(0, 4).map((n) => n.finger)).toEqual([1, 4, 2, 3]);
  });

  it("finger independence alternates two strings (spider)", () => {
    const c = exerciseCycle(p({ type: "finger-independence", difficulty: 1, startFret: 5 }), GTR);
    expect(c.slice(0, 4).map(cell)).toEqual(["5/5", "4/7", "5/6", "4/8"]);
    const skip = exerciseCycle(p({ type: "finger-independence", difficulty: 2, startFret: 5 }), GTR);
    expect(skip[0]!.string - skip[1]!.string).toBe(2);
  });

  it("string skipping skips strings inside each 4-note unit, octaves are real octaves", () => {
    for (const d of [1, 2, 3] as const) {
      const c = exerciseCycle(p({ type: "string-skipping", difficulty: d }), GTR);
      const skip = d === 2 ? 3 : 2;
      for (let u = 0; u < c.length; u += 4) {
        for (let i = u + 1; i < u + 4; i++) expect(Math.abs(c[i]!.string - c[i - 1]!.string)).toBe(skip);
      }
    }
    const oct = exerciseCycle(p({ type: "string-skipping", difficulty: 3, startFret: 5 }), GTR);
    const pitch = (n: { string: number; fret: number }) => STANDARD_TUNING[n.string]! + n.fret;
    for (let i = 0; i < oct.length; i += 2) expect(pitch(oct[i + 1]!) - pitch(oct[i]!)).toBe(12);
  });

  it("legato only picks the first note on each string; hammer-ons go up, pull-offs down", () => {
    for (const d of [1, 2, 3] as const) {
      const song = generateExercise(p({ type: "legato", difficulty: d, startBpm: 60, targetBpm: 60 }), GTR);
      const notes = song.tracks[0]!.notes;
      for (let i = 1; i < notes.length; i++) {
        const n = notes[i]!;
        const prev = notes[i - 1]!;
        const ho = n.techniques.some((t) => t.type === "hammer-on");
        const po = n.techniques.some((t) => t.type === "pull-off");
        if (ho || po) {
          expect(n.string).toBe(prev.string);
          expect(n.pickingDirection).toBeUndefined();
          if (ho) expect(n.fret).toBeGreaterThan(prev.fret);
          if (po) expect(n.fret).toBeLessThan(prev.fret);
        } else {
          expect(n.pickingDirection).toBeDefined();
        }
      }
    }
  });

  it("pentatonic runs stay in the box and group in 3s and 4s", () => {
    const straight = exerciseCycle(p({ type: "pentatonic-runs", difficulty: 1, startFret: 5 }), GTR);
    expect(straight).toHaveLength(22);
    expect(new Set(straight.map((n) => n.fret))).toEqual(new Set([5, 7, 8]));
    const g3 = exerciseCycle(p({ type: "pentatonic-runs", difficulty: 2, startFret: 5 }), GTR);
    expect(g3.slice(0, 6).map(cell)).toEqual(["5/5", "5/8", "4/5", "5/8", "4/5", "4/7"]);
  });

  it("sweeps cross the strings one note each, all down-strokes up and up-strokes down", () => {
    for (const d of [1, 2, 3] as const) {
      const c = exerciseCycle(p({ type: "sweep-picking", difficulty: d, startFret: 5 }), GTR);
      const count = d + 2;
      const up = c.slice(0, count);
      expect(new Set(up.map((n) => n.string)).size).toBe(count);
      for (let i = 1; i < up.length; i++) expect(up[i]!.string).toBe(up[i - 1]!.string - 1);
      expect(up.every((n) => n.pick === "down")).toBe(true);
      expect(c.slice(count).every((n) => n.pick === "up")).toBe(true);
      const pcs = new Set(up.map((n) => (STANDARD_TUNING[n.string]! + n.fret) % 12));
      expect(pcs.size).toBe(3); // a minor triad: root, ♭3, 5
    }
  });

  it("respects the string range", () => {
    const c = exerciseCycle(p({ type: "chromatic", highString: 1, lowString: 3 }), GTR);
    expect(new Set(c.map((n) => n.string))).toEqual(new Set([1, 2, 3]));
  });
});

describe("generated exercise songs", () => {
  it("every type and level is a valid, playable song with fingers and pick directions", () => {
    for (const type of EXERCISE_TYPES) {
      for (const difficulty of [1, 2, 3] as const) {
        for (const notesPerBeat of [2, 3, 4] as const) {
          const song = generateExercise(p({ type, difficulty, notesPerBeat, repetitions: 1, startBpm: 60, targetBpm: 70 }), GTR);
          expect(SongSchema.safeParse(song).success, `${type} ${difficulty}`).toBe(true);
          const notes = song.tracks[0]!.notes;
          expect(notes.length).toBeGreaterThan(3);
          for (const n of notes) {
            expect(STANDARD_TUNING[n.string]! + n.fret).toBe(n.midiNote);
            if (n.fret > 0) expect(n.finger, `${type} ${difficulty} ${n.string}/${n.fret}`).toBeGreaterThanOrEqual(1);
          }
          expect(() => compileTimeline(song)).not.toThrow();
        }
      }
    }
  });

  it("explains when an exercise does not fit on the neck", () => {
    expect(() => generateExercise(p({ type: "chromatic", startFret: 21 }), GTR)).toThrow(/lower start fret/);
  });
});
