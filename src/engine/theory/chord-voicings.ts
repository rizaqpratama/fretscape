import { matchChordShape, OPEN_CHORD_SHAPES } from "../fingering/chord-shapes";
import { pitchClass } from "../music/pitch";
import { chordSymbol, inversionOf, type ChordQuality, type Inversion } from "./chords";

/**
 * Chord voicing finder: every playable way to fret a chord, fingered and ranked.
 *
 * Search: for each 4-fret window up the neck, every string is muted or plays a chord tone
 * inside the window (open strings always allowed). A candidate must contain the required
 * tones, sound at least 3 strings (2 for power chords) with at most one muted string inside,
 * and be fingerable: ≤ 4 fingers, using an index barre when needed (a barre may not cross an
 * open string).
 */

export interface VoicingNote {
  /** 0 = highest string. */
  string: number;
  fret: number;
  midi: number;
  /** Semitones above the chord root (0–11). */
  interval: number;
  finger?: number;
}

export interface ChordVoicing {
  id: string;
  /** Per string, high → low: fret, or null when muted. */
  frets: (number | null)[];
  notes: VoicingNote[];
  /** Index-finger barre, if any. */
  barre?: { fret: number; fromString: number; toString: number };
  /** Lowest fretted fret (1 for open voicings): where the hand sits. */
  position: number;
  inversion: Inversion;
  /** e.g. "C/E" for inversions. */
  symbol: string;
  /** e.g. "Open C shape", "E-shape barre", "A-shape barre". */
  shape?: string;
  /** Lower is easier. */
  difficulty: number;
}

export interface VoicingQuery {
  rootPc: number;
  quality: ChordQuality;
  tuning: readonly number[];
  fretCount: number;
  /** Max voicings returned. */
  limit?: number;
  /** Keep voicings that are a fuller voicing with strings left out (e.g. triads for sweeps). */
  keepPartials?: boolean;
}

const WINDOW = 4;

export function findChordVoicings(q: VoicingQuery): ChordVoicing[] {
  const { rootPc, quality, tuning } = q;
  const n = tuning.length;
  const tones = new Set(quality.intervals.map((i) => pitchClass(rootPc + i)));
  const required = quality.required.map((i) => pitchClass(rootPc + i));
  const minStrings = quality.group === "power" ? 2 : 3;
  const requiredMask = required.reduce((m, pc) => m | (1 << pc), 0);
  const maxFret = Math.min(q.fretCount, 24);
  const seen = new Map<string, ChordVoicing>();

  // Windows start at every fret; the last one still fits inside the fretboard.
  for (let w = 1; w <= Math.max(1, maxFret - WINDOW + 1); w++) {
    // Options per string: null (muted), open string, or chord tones in [w, w + WINDOW - 1].
    const options: (number | null)[][] = [];
    for (let s = 0; s < n; s++) {
      const opts: (number | null)[] = [null];
      if (tones.has(pitchClass(tuning[s]!))) opts.push(0);
      for (let f = w; f < w + WINDOW && f <= maxFret; f++) if (tones.has(pitchClass(tuning[s]! + f))) opts.push(f);
      options.push(opts);
    }
    const frets: (number | null)[] = new Array(n).fill(null);
    // Pitch-class bitmask per option, so most dead ends are rejected without building notes.
    const recurse = (s: number, mask: number, count: number) => {
      if (s === n) {
        if (count < minStrings || (mask & requiredMask) !== requiredMask) return;
        const id = frets.map((f) => (f === null ? "x" : f)).join(",");
        if (seen.has(id)) return; // same voicing from an overlapping window
        const v = evaluate(frets, q, tones, required, minStrings);
        if (v) seen.set(v.id, v);
        return;
      }
      for (const o of options[s]!) {
        frets[s] = o;
        if (o === null) recurse(s + 1, mask, count);
        else recurse(s + 1, mask | (1 << pitchClass(tuning[s]! + o)), count + 1);
      }
      frets[s] = null;
    };
    recurse(0, 0, 0);
  }

  const all = [...seen.values()].sort((a, b) => a.difficulty - b.difficulty || a.position - b.position);
  return (q.keepPartials ? all : dropPartials(all)).slice(0, q.limit ?? 48);
}

function evaluate(
  frets: readonly (number | null)[],
  q: VoicingQuery,
  tones: Set<number>,
  required: number[],
  minStrings: number,
): ChordVoicing | null {
  const { tuning, rootPc, quality } = q;
  const n = tuning.length;
  const sounding: number[] = [];
  for (let s = 0; s < n; s++) if (frets[s] !== null) sounding.push(s);
  if (sounding.length < minStrings) return null;
  // Power chords: compact, low strings only, no open-string clutter beyond the shape.
  if (quality.group === "power" && sounding.length > 3) return null;

  // Strummable: at most one muted string between the highest and lowest sounding string.
  const hi = sounding[0]!;
  const lo = sounding[sounding.length - 1]!;
  const interiorMutes = lo - hi + 1 - sounding.length;
  if (interiorMutes > 1) return null;

  const pcs = new Set(sounding.map((s) => pitchClass(tuning[s]! + frets[s]!)));
  for (const r of required) if (!pcs.has(r)) return null;
  for (const pc of pcs) if (!tones.has(pc)) return null;

  const fretted = sounding.filter((s) => frets[s]! > 0);
  const fr = fretted.map((s) => frets[s]!);
  const minF = fr.length ? Math.min(...fr) : 0;
  const maxF = fr.length ? Math.max(...fr) : 0;
  if (maxF - minF > WINDOW - 1) return null;

  const fingering = assignFingers(frets, fretted);
  if (!fingering) return null;

  const notes: VoicingNote[] = sounding.map((s) => {
    const midi = tuning[s]! + frets[s]!;
    return {
      string: s,
      fret: frets[s]!,
      midi,
      interval: pitchClass(midi - rootPc),
      ...(fingering.fingers.has(s) ? { finger: fingering.fingers.get(s)! } : {}),
    };
  });

  // Familiar open shapes override with the teacher's fingering.
  const positions = notes.map((x) => ({ string: x.string, fret: x.fret }));
  const wanted = chordSymbol(rootPc, quality);
  const open = sounding.length >= 4 ? matchChordShape(positions, tuning, 0, (sh) => sh.name === wanted) : null;
  let shape: string | undefined;
  if (open) {
    shape = `Open ${open.shape.name} shape`;
    notes.forEach((x, i) => {
      const f = open.fingers[i];
      if (f !== undefined) x.finger = f;
      else delete x.finger;
    });
  } else {
    shape = cagedShape(frets, tuning, minF, quality);
  }

  const bass = notes[notes.length - 1]!; // lowest string sounding
  const inversion = inversionOf(bass.interval, quality);

  // ── difficulty (lower = easier / more standard) ─────────────────────────
  const fingerCount = new Set([...fingering.fingers.values()]).size;
  let d = 0;
  d += fingerCount * 0.6;
  if (fingering.barre) d += 0.8 + 0.1 * (fingering.barre.fromString - fingering.barre.toString);
  d += Math.max(0, maxF - minF - 2) * 0.9; // span beyond 3 frets
  d += interiorMutes * 0.8;
  d += minF > 0 ? Math.max(0, minF - 1) * 0.06 : 0;
  // A chord library should lead with full chords; fragments are still listed, lower.
  d += Math.max(0, 5 - sounding.length) * 0.5;
  if (inversion !== "root") d += 0.6;
  // Open strings mixed into a high position are unusual.
  if (minF >= 4) d += notes.filter((x) => x.fret === 0).length * 0.8;
  // Named shapes are the standard forms players learn.
  if (shape?.startsWith("Open")) d -= 1.5;
  else if (shape) d -= 1.0;
  // Muting the bottom strings costs a little (less resonance, harder strum).
  d += (tuning.length - 1 - lo) * 0.15;

  const id = frets.map((f) => (f === null ? "x" : f)).join(",");
  return {
    id,
    frets: [...frets],
    notes,
    ...(fingering.barre ? { barre: fingering.barre } : {}),
    position: Math.max(1, minF),
    inversion,
    symbol: chordSymbol(rootPc, quality, rootPc + bass.interval),
    ...(shape ? { shape } : {}),
    difficulty: Math.round(d * 100) / 100,
  };
}

/**
 * Drop voicings that are just an easier-ranked chord with some strings left out (same frets
 * on every string they play) when the fuller chord is not much harder: "x02220 minus the
 * high e" is the open A, strummed differently, not a separate voicing.
 */
function dropPartials(sorted: ChordVoicing[]): ChordVoicing[] {
  const bassPc = (v: ChordVoicing) => v.notes[v.notes.length - 1]!.midi % 12;
  const isSubset = (v: ChordVoicing, w: ChordVoicing) => {
    if (v === w || v.notes.length >= w.notes.length) return false;
    // A different bass note is a different inversion, not the same chord strummed differently.
    if (bassPc(v) !== bassPc(w)) return false;
    return v.frets.every((f, s) => f === null || w.frets[s] === f);
  };
  return sorted.filter((v) => !sorted.some((w) => isSubset(v, w) && w.difficulty <= v.difficulty + 1.5));
}

/**
 * Fingers for fretted strings: one finger per note in fret order (low strings first);
 * when more than four notes are fretted, the index finger barres the lowest fret.
 */
function assignFingers(
  frets: readonly (number | null)[],
  fretted: number[],
): { fingers: Map<number, number>; barre?: ChordVoicing["barre"] } | null {
  const fingers = new Map<number, number>();
  // Order: by fret, then from the low string (higher index) to the high string.
  const order = [...fretted].sort((a, b) => frets[a]! - frets[b]! || b - a);
  if (order.length <= 4) {
    order.forEach((s, i) => fingers.set(s, i + 1));
    return { fingers };
  }
  const minF = frets[order[0]!]!;
  const atMin = fretted.filter((s) => frets[s] === minF);
  // The barre runs from the lowest barred string up to the highest one.
  const fromString = Math.max(...atMin);
  const toString = Math.min(...atMin);
  if (atMin.length < 2) return null;
  for (let s = toString; s <= fromString; s++) {
    if (frets[s] === 0) return null; // a barre would fret this open string
    if (frets[s] !== null && frets[s]! < minF) return null;
  }
  const rest = order.filter((s) => frets[s] !== minF);
  if (rest.length > 3) return null;
  for (const s of atMin) fingers.set(s, 1);
  rest.forEach((s, i) => fingers.set(s, i + 2));
  return { fingers, barre: { fret: minF, fromString, toString } };
}

/** CAGED name for a movable voicing: an open shape moved up the neck (standard tuning only). */
function cagedShape(
  frets: readonly (number | null)[],
  tuning: readonly number[],
  minF: number,
  quality: ChordQuality,
): string | undefined {
  if (minF < 1 || tuning.length !== 6) return undefined;
  const chart = [...frets].reverse(); // low E → high e, like OPEN_CHORD_SHAPES
  for (const letter of ["E", "A", "C", "G", "D"]) {
    // Only shapes of the same quality: an A major is never called an "Em7 shape".
    for (const shape of OPEN_CHORD_SHAPES.filter((s) => s.name === `${letter}${quality.symbol}`)) {
      // Moved shape: every open-shape fret + offset, where the shape's nut becomes the barre.
      for (const offset of [minF, minF - 1]) {
        if (offset < 1) continue;
        let ok = true;
        let matched = 0;
        for (let i = 0; i < 6; i++) {
          const want = shape.frets[i];
          const got = chart[i];
          if (got === null) continue; // allow omitted strings
          if (want === "x" || Number(want) + offset !== got) {
            ok = false;
            break;
          }
          matched++;
        }
        if (ok && matched >= 4) return `${shape.name}-shape${chart.filter((x) => x === offset).length >= 2 ? " barre" : ""}`;
      }
    }
  }
  return undefined;
}
