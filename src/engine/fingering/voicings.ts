import { positionsForMidi, type FretPosition } from "../fretboard/mapping";
import { matchChordShape } from "./chord-shapes";
import type { FingeredNote, FingeringInstrument, FingeringNoteInput, FingeringPreferences } from "./types";

/** A way to place every note of an event, with one specific hand position. */
export interface HandState {
  notes: FingeredNote[];
  /** Index-finger fret; null = only open strings (hand position carried over). */
  handPosition: number | null;
  /** Cost that depends on this event only. */
  staticCost: number;
  /** Strings used, for transition costs. */
  strings: number[];
  /** Positions key, to group states that only differ by hand position. */
  key: string;
  /** Name of the familiar open-chord shape this state uses, if any. */
  shape?: string;
}

/** Fingers cover 4 frets; a pinky stretch reaches a 5th at extra cost. */
const SPAN = 4;
const IMPOSSIBLE = 25;
/** Static bonus (at familiarShapes = 1) for using a memorised open-chord shape. */
export const FAMILIAR_SHAPE_BONUS = 1.5;
/** Weaker fingers cost a little more, so ties go to index and middle. */
const FINGER_EFFORT = [0, 0, 0.03, 0.1, 0.25];

/**
 * Every string assignment of the event's pitches (distinct strings, reachable frets) whose
 * fretted notes fit inside one hand span (+ stretch).
 */
export function enumerateVoicings(
  notes: readonly FingeringNoteInput[],
  inst: FingeringInstrument,
  prefs: FingeringPreferences,
): FretPosition[][] {
  const capo = inst.capo ?? 0;
  const maxFret = Math.min(prefs.maxFret, inst.fretCount);
  const options = notes.map((n) =>
    n.locked ? [n.locked] : positionsForMidi(n.midi, inst.tuning, maxFret, capo),
  );
  const allLocked = notes.every((n) => n.locked);
  // Most constrained first for faster pruning.
  const order = options.map((_, i) => i).sort((a, b) => options[a]!.length - options[b]!.length);
  const out: FretPosition[][] = [];
  const current: (FretPosition | undefined)[] = new Array(notes.length);
  const used = new Set<number>();

  const recurse = (k: number, lo: number, hi: number) => {
    if (k === order.length) {
      out.push(current.map((p) => p!));
      return;
    }
    const idx = order[k]!;
    for (const pos of options[idx]!) {
      if (used.has(pos.string)) continue;
      let nlo = lo;
      let nhi = hi;
      if (pos.fret > capo) {
        nlo = Math.min(lo, pos.fret);
        nhi = Math.max(hi, pos.fret);
        // Locked tab is kept even if it needs an unusual stretch.
        if (!allLocked && nhi - nlo > SPAN) continue;
      }
      used.add(pos.string);
      current[idx] = pos;
      recurse(k + 1, nlo, nhi);
      used.delete(pos.string);
    }
  };
  recurse(0, Infinity, -Infinity);
  return out;
}

/** Expand a voicing into hand states (one per feasible index-finger fret), with static costs. */
export function handStates(
  voicing: readonly FretPosition[],
  midis: readonly number[],
  inst: FingeringInstrument,
  prefs: FingeringPreferences,
): HandState[] {
  const capo = inst.capo ?? 0;
  const fretted = voicing.filter((p) => p.fret > capo);
  const key = voicing
    .map((p) => `${p.string}:${p.fret}`)
    .sort()
    .join(",");
  const strings = voicing.map((p) => p.string);
  const openCount = voicing.length - fretted.length;
  const openCost = -prefs.openStrings * 0.4 * openCount;

  if (fretted.length === 0) {
    return [
      {
        notes: voicing.map((p, i) => ({ ...p, midi: midis[i]! })),
        handPosition: null,
        staticCost: openCost,
        strings,
        key,
      },
    ];
  }

  const lo = Math.min(...fretted.map((p) => p.fret));
  const hi = Math.max(...fretted.map((p) => p.fret));
  const states: HandState[] = [];
  for (let h = Math.max(capo + 1, hi - SPAN, 1); h <= lo; h++) {
    const fingerFor = new Map<number, number>(); // fret → finger
    let cost = openCost;
    let valid = true;
    for (const p of fretted) {
      const offset = p.fret - h;
      const finger = Math.min(4, offset + 1);
      if (offset === SPAN) cost += prefs.stretchWeight;
      cost += FINGER_EFFORT[finger]!;
      fingerFor.set(p.fret, finger);
    }
    // Distinct frets need distinct fingers (offsets 3 and 4 would both need the pinky).
    const fingers = [...fingerFor.values()];
    if (new Set(fingers).size !== fingers.length) valid = false;
    if (!valid) continue;
    // Several strings on one fret: an index barre is cheap, other fingers less so.
    const perFret = new Map<number, number>();
    for (const p of fretted) perFret.set(p.fret, (perFret.get(p.fret) ?? 0) + 1);
    for (const [fret, count] of perFret) if (count > 1) cost += fret === h ? 0.3 : 0.8 * (count - 1);
    cost += prefs.heightWeight * h;
    if (prefs.anchorPosition !== undefined) cost += prefs.anchorWeight * Math.abs(h - Math.max(1, prefs.anchorPosition));
    states.push({
      notes: voicing.map((p, i) => ({
        ...p,
        midi: midis[i]!,
        ...(p.fret > capo ? { finger: fingerFor.get(p.fret)! } : {}),
      })),
      handPosition: h,
      staticCost: cost,
      strings,
      key,
    });
  }

  // A familiar open-chord shape replaces the generic first-position state: its canonical
  // fingering (e.g. Am = 2-3-1) and a bonus, because the shape is memorised.
  const match = prefs.familiarShapes > 0 ? matchChordShape(voicing, inst.tuning, capo) : null;
  if (match) {
    const h = capo + 1;
    let cost = openCost + prefs.heightWeight * h - FAMILIAR_SHAPE_BONUS * prefs.familiarShapes;
    for (const f of match.fingers) if (f !== undefined) cost += FINGER_EFFORT[f]!;
    if (prefs.anchorPosition !== undefined) cost += prefs.anchorWeight * Math.abs(h - Math.max(1, prefs.anchorPosition));
    const canonical: HandState = {
      notes: voicing.map((p, i) => ({
        ...p,
        midi: midis[i]!,
        ...(match.fingers[i] !== undefined ? { finger: match.fingers[i]! } : {}),
      })),
      handPosition: h,
      staticCost: cost,
      strings,
      key,
      shape: match.shape.name,
    };
    return [canonical, ...states.filter((st) => st.handPosition !== h)];
  }

  if (states.length === 0) {
    // Only reachable for locked tab with a stretch the model cannot finger: keep the
    // positions, finger what fits from the lowest fret, flag the cost.
    states.push({
      notes: voicing.map((p, i) => ({
        ...p,
        midi: midis[i]!,
        ...(p.fret > capo && p.fret - lo < SPAN ? { finger: p.fret - lo + 1 } : {}),
      })),
      handPosition: lo,
      staticCost: openCost + IMPOSSIBLE,
      strings,
      key,
    });
  }
  return states;
}
