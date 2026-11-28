import {
  DEFAULT_PREFERENCES,
  type FingeredEvent,
  type FingeringAlternative,
  type FingeringEvent,
  type FingeringInstrument,
  type FingeringPreferences,
  type FingeringResult,
} from "./types";
import { enumerateVoicings, handStates, type HandState } from "./voicings";

/**
 * Fingering optimizer: dynamic programming over (voicing × hand position) states.
 *
 * A forward pass finds the cheapest path; a backward pass gives, for every state, the
 * cost of the cheapest *complete* path through it, so alternatives at any event can be
 * ranked exactly instead of greedily.
 *
 * Hand position = the fret under the index finger; fingers 1–4 cover four frets and a
 * pinky stretch reaches a fifth. Open-string-only events keep the previous hand position.
 */

/** Max states kept per event (cheapest by static cost). Keeps long pieces fast. */
const BEAM = 64;
const EPS = 1e-6;

interface Node {
  hs: HandState;
  /** Hand position in effect after this event (carried through open-only events). */
  eff: number | null;
  f: number;
  b: number;
  prev: number;
}

export function optimizeFingering(
  events: readonly FingeringEvent[],
  inst: FingeringInstrument,
  preferences: Partial<FingeringPreferences> = {},
): FingeringResult {
  const prefs: FingeringPreferences = { ...DEFAULT_PREFERENCES, maxFret: inst.fretCount, ...preferences };
  const unplayable: FingeringResult["unplayable"] = [];

  // ── candidate states per event ───────────────────────────────────────────
  const candidates: HandState[][] = events.map((ev, i) => {
    let notes = [...ev.notes];
    let voicings = enumerateVoicings(notes, inst, prefs);
    // Drop the hardest-to-place notes until the event becomes playable.
    while (voicings.length === 0 && notes.length > 0) {
      // Drop the note with the fewest positions; on a tie the higher one, so the bass survives.
      const counts = notes.map((n) => (n.locked ? 99 : countPositions(n.midi, inst, prefs)));
      const min = Math.min(...counts);
      let drop = -1;
      notes.forEach((n, k) => {
        if (counts[k] === min && (drop < 0 || n.midi > notes[drop]!.midi)) drop = k;
      });
      unplayable.push({ event: i, midi: notes[drop]!.midi });
      notes = notes.filter((_, k) => k !== drop);
      voicings = notes.length ? enumerateVoicings(notes, inst, prefs) : [];
    }
    if (notes.length === 0) {
      return [{ notes: [], handPosition: null, staticCost: 0, strings: [], key: "" }];
    }
    const midis = notes.map((n) => n.midi);
    const states = voicings.flatMap((v) => handStates(v, midis, inst, prefs));
    states.sort((a, b) => a.staticCost - b.staticCost);
    return states.slice(0, BEAM);
  });

  // ── forward pass ─────────────────────────────────────────────────────────
  const layers: Node[][] = [];
  for (let i = 0; i < events.length; i++) {
    const layer: Node[] = [];
    const prevLayer = i > 0 ? layers[i - 1]! : null;
    for (const hs of candidates[i]!) {
      if (hs.handPosition === null && prevLayer) {
        // Open-only: one node per hand position carried in from the previous event.
        const effs = new Set(prevLayer.map((n) => n.eff));
        for (const eff of effs) layer.push({ hs, eff, f: Infinity, b: 0, prev: -1 });
      } else {
        layer.push({ hs, eff: hs.handPosition, f: Infinity, b: 0, prev: -1 });
      }
    }
    for (const node of layer) {
      if (!prevLayer) {
        node.f = node.hs.staticCost;
        continue;
      }
      for (let k = 0; k < prevLayer.length; k++) {
        const u = prevLayer[k]!;
        if (!compatible(u, node)) continue;
        const c = u.f + transition(u, node, events[i - 1]!, events[i]!, prefs) + node.hs.staticCost;
        if (c < node.f) {
          node.f = c;
          node.prev = k;
        }
      }
    }
    layers.push(layer);
  }

  // ── backward pass ────────────────────────────────────────────────────────
  for (let i = layers.length - 2; i >= 0; i--) {
    const next = layers[i + 1]!;
    for (const node of layers[i]!) {
      let best = Infinity;
      for (const w of next) {
        if (!compatible(node, w)) continue;
        const c = transition(node, w, events[i]!, events[i + 1]!, prefs) + w.hs.staticCost + w.b;
        if (c < best) best = c;
      }
      node.b = best;
    }
  }

  // ── reconstruct the optimum ──────────────────────────────────────────────
  const path: Node[] = new Array(layers.length);
  let cost = 0;
  if (layers.length > 0) {
    const last = layers[layers.length - 1]!;
    let bi = 0;
    for (let k = 1; k < last.length; k++) if (last[k]!.f < last[bi]!.f) bi = k;
    cost = last[bi]!.f;
    for (let i = layers.length - 1, k = bi; i >= 0; i--) {
      const node = layers[i]![k]!;
      path[i] = node;
      k = node.prev;
    }
  }

  const result: FingeredEvent[] = path.map((n) => ({ notes: n.hs.notes, handPosition: n.eff }));

  return {
    events: result,
    cost,
    unplayable,
    alternatives(eventIndex: number, limit = 5): FingeringAlternative[] {
      const layer = layers[eventIndex];
      if (!layer) return [];
      const byKey = new Map<string, { node: Node; total: number }>();
      for (const node of layer) {
        const total = node.f + node.b;
        if (!Number.isFinite(total)) continue;
        const prev = byKey.get(node.hs.key);
        if (!prev || total < prev.total) byKey.set(node.hs.key, { node, total });
      }
      return [...byKey.values()]
        .sort((a, b) => a.total - b.total)
        .slice(0, limit)
        .map(({ node, total }) => ({
          notes: node.hs.notes,
          handPosition: node.eff,
          ...(node.hs.shape ? { shape: node.hs.shape } : {}),
          // Forward and backward sums differ only by float rounding on the optimal path.
          costDelta: total - cost < 1e-9 ? 0 : total - cost,
        }));
    },
  };
}

function compatible(u: Node, v: Node): boolean {
  // An open-only state carries exactly its predecessor's hand position.
  return v.hs.handPosition !== null || v.eff === u.eff;
}

function transition(
  u: Node,
  v: Node,
  ev0: FingeringEvent,
  ev1: FingeringEvent,
  prefs: FingeringPreferences,
): number {
  let cost = 0;
  const gap = ev1.time - ev0.end;
  // Moving during a rest is easier than moving between connected notes.
  const ease = gap > 0.2 ? 0.5 : 1;
  if (u.eff !== null && v.hs.handPosition !== null) {
    const d = Math.abs(v.hs.handPosition - u.eff);
    // Landing on a memorised shape is much easier than finding arbitrary frets.
    const landing = v.hs.shape ? 1 - 0.75 * prefs.familiarShapes : 1;
    if (d > 0) cost += (0.5 + prefs.shiftWeight * shiftDistance(d)) * ease * landing;
  }
  const a = u.hs.notes;
  const b = v.hs.notes;
  if (a.length === 1 && b.length === 1) {
    const ds = Math.abs(a[0]!.string - b[0]!.string);
    cost += prefs.stringChangeWeight * Math.max(0, ds - 1);
    // A repeated pitch should usually stay where it is.
    if (a[0]!.midi === b[0]!.midi && (a[0]!.string !== b[0]!.string || a[0]!.fret !== b[0]!.fret)) cost += 0.6;
  }
  // Re-using a string that is still ringing cuts the earlier note short.
  if (ev0.end > ev1.time + EPS) {
    for (const n of b) {
      const ringing = a.find((p) => p.string === n.string);
      if (ringing && ringing.fret !== n.fret) cost += 1.5;
    }
  }
  return cost;
}

/**
 * Effective hand-shift distance: linear for small moves (staying in position matters), much
 * flatter beyond 4 frets: once the hand lifts off, a 9-fret jump is not twice a 4-fret one.
 */
export function shiftDistance(d: number): number {
  return d <= 4 ? d : 4 + 0.35 * (d - 4);
}

function countPositions(midi: number, inst: FingeringInstrument, prefs: FingeringPreferences): number {
  const capo = inst.capo ?? 0;
  const max = Math.min(prefs.maxFret, inst.fretCount);
  let c = 0;
  for (const open of inst.tuning) {
    const f = midi - open;
    if (f >= capo && f <= max) c++;
  }
  return c;
}

export interface FingeringSuggestion {
  label: string;
  result: FingeringResult;
  /** Cost under neutral preferences (comparable across suggestions). */
  neutralCost: number;
}

/**
 * Several genuinely different whole-passage fingerings: the neutral optimum plus versions
 * pulled towards common positions, de-duplicated and ranked by neutral cost.
 */
export function suggestFingerings(
  events: readonly FingeringEvent[],
  inst: FingeringInstrument,
  preferences: Partial<FingeringPreferences> = {},
  count = 3,
): FingeringSuggestion[] {
  const anchors: { label: string; anchor?: number; open?: number }[] = [
    { label: "Best overall" },
    { label: "Open position", anchor: 1, open: 1 },
    { label: "Position V", anchor: 5 },
    { label: "Position VII", anchor: 7 },
    { label: "Position IX", anchor: 9 },
    { label: "Position XII", anchor: 12 },
  ];
  const seen = new Set<string>();
  const out: FingeringSuggestion[] = [];
  for (const a of anchors) {
    const prefs: Partial<FingeringPreferences> = { ...preferences };
    if (a.anchor !== undefined) {
      prefs.anchorPosition = a.anchor;
      prefs.anchorWeight = 1.2;
    }
    if (a.open !== undefined) prefs.openStrings = a.open;
    const result = optimizeFingering(events, inst, prefs);
    const signature = result.events.map((e) => e.notes.map((n) => `${n.string}:${n.fret}`).join("+")).join("|");
    if (seen.has(signature)) continue;
    seen.add(signature);
    out.push({ label: a.label, result, neutralCost: evaluateCost(events, result, inst, preferences) });
  }
  return out.sort((x, y) => x.neutralCost - y.neutralCost).slice(0, count);
}

/** Cost of a fixed fingering under neutral preferences, by re-running with every note locked. */
export function evaluateCost(
  events: readonly FingeringEvent[],
  result: FingeringResult,
  inst: FingeringInstrument,
  preferences: Partial<FingeringPreferences> = {},
): number {
  const lockedEvents = events.map((ev, i) => ({
    ...ev,
    notes: result.events[i]!.notes.map((n) => ({ midi: n.midi, locked: { string: n.string, fret: n.fret } })),
  }));
  return optimizeFingering(lockedEvents, inst, preferences).cost;
}
