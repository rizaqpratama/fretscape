export interface FretPosition {
  /** 0 = highest-pitched string. */
  string: number;
  /** Physical fret from the nut. */
  fret: number;
}

/** Pitch sounded at a physical fret. The capo does not change this; it limits which frets are reachable. */
export function midiAt(tuning: readonly number[], string: number, fret: number): number {
  const open = tuning[string];
  if (open === undefined) throw new Error(`String ${string} does not exist in a ${tuning.length}-string tuning`);
  return open + fret;
}

/**
 * Every position that sounds `midi`. With a capo, frets behind the capo are unreachable
 * and the "open" string sounds at the capo fret.
 */
export function positionsForMidi(
  midi: number,
  tuning: readonly number[],
  fretCount: number,
  capo = 0,
): FretPosition[] {
  const out: FretPosition[] = [];
  for (let s = 0; s < tuning.length; s++) {
    const fret = midi - tuning[s]!;
    if (fret >= capo && fret <= fretCount) out.push({ string: s, fret });
  }
  return out;
}

/**
 * Re-pitch a fretted note for a new tuning, keeping string and fret (what a player does
 * when they play a tab written for E♭ standard on a guitar in E standard).
 */
export function retunedMidi(newTuning: readonly number[], string: number, fret: number): number {
  return midiAt(newTuning, string, fret);
}
