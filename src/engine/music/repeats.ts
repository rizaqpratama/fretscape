import type { Direction, Measure } from "./schema";

/**
 * Playback order of written measures: repeats, alternate endings and D.C./D.S./Coda/Fine.
 *
 * Repeats
 * - `repeatStart` opens a repeat (a closing bar without an opening one repeats from the start).
 * - `repeatCount` on a closing bar is the total number of passes (2 = play twice).
 * - `alternateEndings` is a bitmask: bit k set = played on pass k + 1.
 *
 * Jumps (the conventions Guitar Pro users expect)
 * - A jump (D.C., D.S., D.S.S. and their "al Coda" / "al Double Coda" / "al Fine" variants) is
 *   taken at the end of its bar, once, and only on the last pass of a repeat around it.
 * - D.C. goes to the first bar; D.S. / D.S.S. go to the Segno / Segno-Segno, searching
 *   backwards from the jump first.
 * - After a jump, repeats are played as their final pass: no repeating, only the last ending.
 * - "al Coda": on reaching "To Coda" (after the jump), continue at the Coda, searching forwards
 *   first; from there repeats behave normally again. "al Fine": stop at the bar marked Fine.
 *   A plain D.C. / D.S. plays on to the end.
 *
 * Nested repeats are not supported. A guard stops malformed input from looping forever.
 */

type Bar = Pick<Measure, "repeatStart" | "repeatCount" | "alternateEndings" | "directions">;

interface JumpRule {
  jump: Direction;
  /** null = the first bar (da capo). */
  target: Direction | null;
  /** After the jump, where to leave: a "to coda" mark, or Fine (stop). */
  until: Direction | null;
  /** Where to continue after `until` (null = stop). */
  continueAt: Direction | null;
}

/** Checked in this order when a bar carries several jumps. */
const JUMPS: JumpRule[] = [
  { jump: "dc", target: null, until: null, continueAt: null },
  { jump: "dc-al-coda", target: null, until: "to-coda", continueAt: "coda" },
  { jump: "dc-al-double-coda", target: null, until: "to-double-coda", continueAt: "double-coda" },
  { jump: "dc-al-fine", target: null, until: "fine", continueAt: null },
  { jump: "ds", target: "segno", until: null, continueAt: null },
  { jump: "ds-al-coda", target: "segno", until: "to-coda", continueAt: "coda" },
  { jump: "ds-al-double-coda", target: "segno", until: "to-double-coda", continueAt: "double-coda" },
  { jump: "ds-al-fine", target: "segno", until: "fine", continueAt: null },
  { jump: "dss", target: "segno-segno", until: null, continueAt: null },
  { jump: "dss-al-coda", target: "segno-segno", until: "to-coda", continueAt: "coda" },
  { jump: "dss-al-double-coda", target: "segno-segno", until: "to-double-coda", continueAt: "double-coda" },
  { jump: "dss-al-fine", target: "segno-segno", until: "fine", continueAt: null },
];

export function playbackOrder(measures: readonly Bar[]): number[] {
  const order: number[] = [];
  const n = measures.length;
  const limit = n * 32 + 32;
  const has = (i: number, d: Direction) => !!measures[i]?.directions?.includes(d);
  /** Nearest bar with `d`: searching backwards (or forwards) from `from` first, then the other way. */
  const find = (d: Direction, from: number, backwardsFirst: boolean): number => {
    const scan = (step: number) => {
      for (let k = from; k >= 0 && k < n; k += step) if (has(k, d)) return k;
      return -1;
    };
    const first = scan(backwardsFirst ? -1 : 1);
    return first !== -1 ? first : scan(backwardsFirst ? 1 : -1);
  };
  /**
   * The final pass for an alternate-ending bar: the highest ending number in the run of
   * consecutive ending bars it belongs to ("1." | "2." → 2). Endings can sit after the closing
   * bar, so this cannot be read from the next closing bar.
   */
  const finalPass = (i: number): number => {
    let mask = 0;
    for (let k = i; k >= 0 && measures[k]!.alternateEndings; k--) mask |= measures[k]!.alternateEndings!;
    for (let k = i + 1; k < n && measures[k]!.alternateEndings; k++) mask |= measures[k]!.alternateEndings!;
    return mask ? 32 - Math.clz32(mask) : 1;
  };

  let start = 0;
  let pass = 1;
  let fromJump = false;
  let active: JumpRule | null = null;
  const taken = new Set<number>();

  for (let i = 0; i < n && order.length < limit; ) {
    const m = measures[i]!;
    if (m.repeatStart && !fromJump) {
      start = i;
      pass = 1;
    }
    fromJump = false;
    // After a D.C./D.S., repeats are played as their final pass.
    const effectivePass = active ? finalPass(i) : pass;
    if (m.alternateEndings && !(m.alternateEndings & (1 << (effectivePass - 1)))) {
      i++;
      continue;
    }
    order.push(i);

    const count = m.repeatCount ?? 0;
    const willRepeat = !active && count > 1 && pass < count;

    // Jumps and their exits are decided at the end of the bar.
    if (m.directions?.length) {
      if (!active) {
        if (!taken.has(i) && !willRepeat) {
          const rule = JUMPS.find((r) => has(i, r.jump) && (r.target === null || find(r.target, i, true) !== -1));
          if (rule) {
            taken.add(i);
            active = rule;
            i = rule.target === null ? 0 : find(rule.target, i, true);
            pass = 1;
            fromJump = true;
            continue;
          }
        }
      } else if (active.until && has(i, active.until)) {
        if (active.continueAt === null) break; // Fine
        const next = find(active.continueAt, i, false);
        if (next !== -1) {
          active = null;
          pass = 1;
          start = next;
          i = next;
          continue;
        }
      }
    }

    if (willRepeat) {
      pass++;
      i = start;
      fromJump = true;
      continue;
    }
    i++;
  }
  return order;
}

export function hasRepeats(measures: readonly Bar[]): boolean {
  return measures.some((m) => m.repeatStart || (m.repeatCount ?? 0) > 1 || !!m.alternateEndings || !!m.directions?.length);
}
