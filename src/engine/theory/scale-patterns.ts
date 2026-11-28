import { pitchClass } from "../music/pitch";
import { scaleTones, scaleType, type ScaleType } from "./scales";

export interface ScaleNote {
  /** 0 = highest string. */
  string: number;
  fret: number;
  midi: number;
  /** Degree label, e.g. "♭3". */
  label: string;
  /** Spelled note name, e.g. "F#". */
  name: string;
  root: boolean;
  finger?: number;
}

export type PatternSystem = "3nps" | "boxes";

export interface ScalePattern {
  /** 1-based; position 1 starts on the root on the lowest string. */
  index: number;
  system: PatternSystem;
  /** Ascending order: low string first, then by fret. */
  notes: ScaleNote[];
  minFret: number;
  maxFret: number;
}

export interface ScaleNeckQuery {
  rootPc: number;
  scale: ScaleType;
  tuning: readonly number[];
  fretCount: number;
}

/** Every scale note on the neck (for the whole-neck view). */
export function scaleOnNeck(q: ScaleNeckQuery): ScaleNote[] {
  const tones = scaleTones(q.rootPc, q.scale);
  const out: ScaleNote[] = [];
  for (let s = q.tuning.length - 1; s >= 0; s--) {
    for (let f = 0; f <= q.fretCount; f++) {
      const midi = q.tuning[s]! + f;
      const t = tones.find((x) => x.pc === pitchClass(midi));
      if (t) out.push({ string: s, fret: f, midi, label: t.label, name: t.name, root: t.interval === 0 });
    }
  }
  return out;
}

/** Which pattern systems make sense for a scale. */
export function patternSystems(scale: ScaleType): PatternSystem[] {
  if (scale.group === "pentatonic") return ["boxes"];
  return ["3nps"];
}

/**
 * Positions by "N notes per string": start on scale degree k on the lowest string (lowest
 * fret 0–11), then walk up the scale, N consecutive scale notes per string. With N = 2 this
 * yields the five standard pentatonic boxes; with N = 3 the seven 3-notes-per-string patterns.
 * Box scales with extra tones (blues) get those tones added wherever they fall inside a
 * string's box range.
 */
export function scalePatterns(q: ScaleNeckQuery, system: PatternSystem): ScalePattern[] {
  const base = q.scale.boxBase ? scaleType(q.scale.boxBase) : q.scale;
  const perString = system === "boxes" ? 2 : 3;
  const allTones = scaleTones(q.rootPc, q.scale);
  const baseTones = scaleTones(q.rootPc, base);
  const n = q.tuning.length;
  const low = q.tuning[n - 1]!;
  const patterns: ScalePattern[] = [];

  baseTones.forEach((start, k) => {
    const basePcs = baseTones.map((t) => t.pc);
    // 1) Walk up the base scale from degree k on the lowest string (fret 0–11), N per string.
    const seq: { pitch: number; string: number }[] = [];
    let pitch = low + pitchClass(start.pc - low);
    for (let s = n - 1; s >= 0; s--) {
      let count = 0;
      while (count < perString) {
        if (basePcs.includes(pitchClass(pitch)) && pitch >= q.tuning[s]!) {
          seq.push({ pitch, string: s });
          count++;
        }
        pitch++;
      }
    }
    const boxMax = Math.max(...seq.map((x) => x.pitch - q.tuning[x.string]!));
    // 2) Extra tones (e.g. the blue ♭5) between consecutive base notes: on the lower note's
    //    string if it stays within a fret of the box, otherwise on the next string.
    const placed = [...seq];
    for (let i = 0; i + 1 < seq.length; i++) {
      const a = seq[i]!;
      const b = seq[i + 1]!;
      for (let p = a.pitch + 1; p < b.pitch; p++) {
        const t = allTones.find((x) => x.pc === pitchClass(p));
        if (!t || basePcs.includes(t.pc)) continue;
        const onA = p - q.tuning[a.string]!;
        placed.push({ pitch: p, string: a.string === b.string || onA <= boxMax + 1 ? a.string : b.string });
      }
    }
    // 3) Notes per string, ascending, with fingers.
    const notes: ScaleNote[] = [];
    for (let s = n - 1; s >= 0; s--) {
      const pitches = placed.filter((x) => x.string === s).map((x) => x.pitch).sort((x, y) => x - y);
      const fingers = fingerString(pitches.map((p) => p - q.tuning[s]!));
      pitches.forEach((p, i) => {
        const t = allTones.find((x) => x.pc === pitchClass(p))!;
        notes.push({
          string: s,
          fret: p - q.tuning[s]!,
          midi: p,
          label: t.label,
          name: t.name,
          root: t.interval === 0,
          ...(fingers[i] !== undefined ? { finger: fingers[i] } : {}),
        });
      });
    }
    const frets = notes.map((x) => x.fret);
    if (Math.max(...frets) > q.fretCount) return; // does not fit on this neck
    patterns.push({ index: k + 1, system, notes, minFret: Math.min(...frets), maxFret: Math.max(...frets) });
  });
  return patterns;
}

/**
 * Fingers for one string's notes (ascending frets). Index on the first fretted note, pinky on
 * the last when it is 3+ frets away; open strings take no finger and, in open position, fingers
 * follow fret numbers.
 */
export function fingerString(frets: readonly number[]): (number | undefined)[] {
  const fretted = frets.filter((f) => f > 0);
  if (fretted.length === 0) return frets.map(() => undefined);
  // Open position: one finger per fret.
  if (frets.some((f) => f === 0)) return frets.map((f) => (f === 0 ? undefined : Math.min(4, f)));
  const first = fretted[0]!;
  return frets.map((f) => {
    if (f === 0) return undefined;
    const off = f - first;
    if (off === 0) return 1;
    const last = fretted[fretted.length - 1]!;
    const span = last - first;
    if (f === last) return Math.min(4, span + 1);
    // Middle notes: next finger up, or the 3rd when the last note is only a fret above.
    if (off === 1) return 2;
    return last - f === 1 ? 3 : 2;
  });
}
