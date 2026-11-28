import type { Measure, TimeSignatureEvent } from "./schema";

export function measureTicks(numerator: number, denominator: number, ppq: number): number {
  return Math.round((numerator * 4 * ppq) / denominator);
}

/** Build a contiguous measure list from time-signature events. */
export function buildMeasures(
  timeSignatures: readonly TimeSignatureEvent[],
  measureCount: number,
  ppq: number,
): Measure[] {
  const ts = [...timeSignatures].sort((a, b) => a.tick - b.tick);
  if (ts.length === 0 || ts[0]!.tick !== 0) ts.unshift({ tick: 0, numerator: 4, denominator: 4 });
  const out: Measure[] = [];
  let tick = 0;
  let tsIndex = 0;
  for (let i = 0; i < measureCount; i++) {
    while (tsIndex + 1 < ts.length && ts[tsIndex + 1]!.tick <= tick) tsIndex++;
    const { numerator, denominator } = ts[tsIndex]!;
    const durationTicks = measureTicks(numerator, denominator, ppq);
    out.push({ index: i, startTick: tick, durationTicks, numerator, denominator });
    tick += durationTicks;
  }
  return out;
}

/** Index of the measure containing `tick` (clamped to the valid range). */
export function measureIndexAtTick(measures: readonly Measure[], tick: number): number {
  let lo = 0;
  let hi = measures.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (measures[mid]!.startTick <= tick) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Ticks of every beat in `[fromTick, toTick)`, with the beat-in-measure index (0 = downbeat). */
export function* beatsBetween(
  measures: readonly Measure[],
  fromTick: number,
  toTick: number,
  ppq: number,
): Generator<{ tick: number; beat: number; measure: number }> {
  if (toTick <= fromTick || measures.length === 0) return;
  for (let m = measureIndexAtTick(measures, fromTick); m < measures.length; m++) {
    const meas = measures[m]!;
    if (meas.startTick >= toTick) return;
    const beatTicks = (4 * ppq) / meas.denominator;
    for (let b = 0; b < meas.numerator; b++) {
      const tick = meas.startTick + Math.round(b * beatTicks);
      if (tick >= toTick) return;
      if (tick >= fromTick) yield { tick, beat: b, measure: m };
    }
  }
}
