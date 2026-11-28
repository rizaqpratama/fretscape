import type { Measure } from "./schema";

/**
 * Playback order of written measures, expanding repeats and alternate endings.
 *
 * - `repeatStart` opens a repeat (a closing bar without an opening one repeats from the start).
 * - `repeatCount` on a closing bar is the total number of passes (2 = play twice).
 * - `alternateEndings` is a bitmask: bit k set = played on pass k + 1. After the last pass, the
 *   pass number is kept so a following "2." ending is still recognised.
 *
 * Nested repeats and D.C./D.S./Coda/Fine are not supported (they are rare in guitar tab and
 * are reported by the importer). A guard stops malformed input from looping forever.
 */
export function playbackOrder(measures: readonly Pick<Measure, "repeatStart" | "repeatCount" | "alternateEndings">[]): number[] {
  const order: number[] = [];
  let start = 0;
  let pass = 1;
  let fromJump = false;
  const limit = measures.length * 16 + 16;
  for (let i = 0; i < measures.length && order.length < limit; ) {
    const m = measures[i]!;
    if (m.repeatStart && !fromJump) {
      start = i;
      pass = 1;
    }
    fromJump = false;
    if (m.alternateEndings && !(m.alternateEndings & (1 << (pass - 1)))) {
      i++;
      continue;
    }
    order.push(i);
    const count = m.repeatCount ?? 0;
    if (count > 1 && pass < count) {
      pass++;
      i = start;
      fromJump = true;
      continue;
    }
    i++;
  }
  return order;
}

export function hasRepeats(measures: readonly Pick<Measure, "repeatStart" | "repeatCount" | "alternateEndings">[]): boolean {
  return measures.some((m) => m.repeatStart || (m.repeatCount ?? 0) > 1 || !!m.alternateEndings);
}
