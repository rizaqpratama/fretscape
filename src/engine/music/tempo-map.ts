import type { TempoEvent } from "./schema";

interface Segment {
  tick: number;
  seconds: number;
  bpm: number;
  secondsPerTick: number;
}

/**
 * Piecewise-constant tempo map. Converts between ticks and song seconds (speed 1.0).
 * Construction is O(n log n), lookups are O(log n).
 */
export class TempoMap {
  private readonly segments: Segment[];

  constructor(
    events: readonly TempoEvent[],
    readonly ticksPerQuarterNote: number,
  ) {
    if (ticksPerQuarterNote <= 0) throw new Error("ticksPerQuarterNote must be > 0");
    const sorted = [...events].sort((a, b) => a.tick - b.tick);
    if (sorted.length === 0 || sorted[0]!.tick > 0) {
      sorted.unshift({ tick: 0, bpm: sorted[0]?.bpm ?? 120 });
    }
    // Collapse events on the same tick (last one wins).
    const dedup: TempoEvent[] = [];
    for (const e of sorted) {
      if (!(e.bpm > 0)) throw new Error(`Invalid BPM ${e.bpm} at tick ${e.tick}`);
      if (dedup.length && dedup[dedup.length - 1]!.tick === e.tick) dedup[dedup.length - 1] = e;
      else dedup.push(e);
    }
    this.segments = [];
    let seconds = 0;
    for (let i = 0; i < dedup.length; i++) {
      const e = dedup[i]!;
      if (i > 0) {
        const prev = this.segments[i - 1]!;
        seconds = prev.seconds + (e.tick - prev.tick) * prev.secondsPerTick;
      }
      this.segments.push({
        tick: e.tick,
        seconds,
        bpm: e.bpm,
        secondsPerTick: 60 / (e.bpm * ticksPerQuarterNote),
      });
    }
  }

  private segmentForTick(tick: number): Segment {
    const s = this.segments;
    let lo = 0;
    let hi = s.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (s[mid]!.tick <= tick) lo = mid;
      else hi = mid - 1;
    }
    return s[lo]!;
  }

  private segmentForSeconds(seconds: number): Segment {
    const s = this.segments;
    let lo = 0;
    let hi = s.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (s[mid]!.seconds <= seconds) lo = mid;
      else hi = mid - 1;
    }
    return s[lo]!;
  }

  tickToSeconds(tick: number): number {
    const seg = this.segmentForTick(tick);
    return seg.seconds + (tick - seg.tick) * seg.secondsPerTick;
  }

  /** Fractional ticks (not rounded) so animation stays smooth. */
  secondsToTick(seconds: number): number {
    const seg = this.segmentForSeconds(seconds);
    return seg.tick + (seconds - seg.seconds) / seg.secondsPerTick;
  }

  bpmAtTick(tick: number): number {
    return this.segmentForTick(tick).bpm;
  }

  get events(): readonly TempoEvent[] {
    return this.segments.map(({ tick, bpm }) => ({ tick, bpm }));
  }
}
