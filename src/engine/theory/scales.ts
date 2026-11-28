import { pitchClass } from "../music/pitch";

/**
 * Scales as (interval, degree) pairs. The degree drives spelling and interval names, so the
 * blues scale's extra note is a ♭5 (not ♯4) and lydian has a ♯4 (not ♭5).
 */
export interface ScaleType {
  id: string;
  name: string;
  group: "major-minor" | "pentatonic" | "mode";
  /** [semitones above the root, scale degree 1–7]. */
  tones: readonly (readonly [number, number])[];
  /** For "box" patterns: build boxes from this base scale, then add the remaining tones inside them. */
  boxBase?: string;
}

export const SCALE_TYPES: readonly ScaleType[] = [
  { id: "major", name: "Major", group: "major-minor", tones: [[0, 1], [2, 2], [4, 3], [5, 4], [7, 5], [9, 6], [11, 7]] },
  { id: "minor", name: "Natural minor", group: "major-minor", tones: [[0, 1], [2, 2], [3, 3], [5, 4], [7, 5], [8, 6], [10, 7]] },
  { id: "harmonic-minor", name: "Harmonic minor", group: "major-minor", tones: [[0, 1], [2, 2], [3, 3], [5, 4], [7, 5], [8, 6], [11, 7]] },
  { id: "melodic-minor", name: "Melodic minor", group: "major-minor", tones: [[0, 1], [2, 2], [3, 3], [5, 4], [7, 5], [9, 6], [11, 7]] },
  { id: "major-pentatonic", name: "Major pentatonic", group: "pentatonic", tones: [[0, 1], [2, 2], [4, 3], [7, 5], [9, 6]] },
  { id: "minor-pentatonic", name: "Minor pentatonic", group: "pentatonic", tones: [[0, 1], [3, 3], [5, 4], [7, 5], [10, 7]] },
  {
    id: "blues",
    name: "Blues",
    group: "pentatonic",
    tones: [[0, 1], [3, 3], [5, 4], [6, 5], [7, 5], [10, 7]],
    boxBase: "minor-pentatonic",
  },
  { id: "dorian", name: "Dorian", group: "mode", tones: [[0, 1], [2, 2], [3, 3], [5, 4], [7, 5], [9, 6], [10, 7]] },
  { id: "phrygian", name: "Phrygian", group: "mode", tones: [[0, 1], [1, 2], [3, 3], [5, 4], [7, 5], [8, 6], [10, 7]] },
  { id: "lydian", name: "Lydian", group: "mode", tones: [[0, 1], [2, 2], [4, 3], [6, 4], [7, 5], [9, 6], [11, 7]] },
  { id: "mixolydian", name: "Mixolydian", group: "mode", tones: [[0, 1], [2, 2], [4, 3], [5, 4], [7, 5], [9, 6], [10, 7]] },
  { id: "locrian", name: "Locrian", group: "mode", tones: [[0, 1], [1, 2], [3, 3], [5, 4], [6, 5], [8, 6], [10, 7]] },
];

export function scaleType(id: string): ScaleType {
  const s = SCALE_TYPES.find((x) => x.id === id);
  if (!s) throw new Error(`Unknown scale "${id}"`);
  return s;
}

const LETTERS = ["C", "D", "E", "F", "G", "A", "B"] as const;
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];
const MAJOR_DEGREE = [0, 2, 4, 5, 7, 9, 11];

function accidental(diff: number): string {
  return diff > 0 ? "#".repeat(diff) : "b".repeat(-diff);
}

function wrap(diff: number): number {
  let d = diff % 12;
  if (d > 6) d -= 12;
  if (d < -6) d += 12;
  return d;
}

/** Possible spellings of a pitch class as a scale root (no E♯/F♭/B♯/C♭ roots). */
function rootSpellings(pc: number): string[] {
  const p = pitchClass(pc);
  const out: string[] = [];
  for (let l = 0; l < 7; l++) {
    const d = wrap(p - LETTER_PC[l]!);
    if (Math.abs(d) <= 1) {
      const name = `${LETTERS[l]}${accidental(d)}`;
      if (!["E#", "Fb", "B#", "Cb"].includes(name)) out.push(name);
    }
  }
  return out;
}

function spellFrom(root: string, scale: ScaleType): string[] {
  const rootLetter = LETTERS.indexOf(root[0] as (typeof LETTERS)[number]);
  const rootPc = pitchClass(LETTER_PC[rootLetter]! + (root.includes("#") ? root.length - 1 : -(root.length - 1)));
  return scale.tones.map(([interval, degree]) => {
    const letter = (rootLetter + degree - 1) % 7;
    return `${LETTERS[letter]}${accidental(wrap(rootPc + interval - LETTER_PC[letter]!))}`;
  });
}

const accidentalCount = (names: string[]) => names.reduce((n, s) => n + s.length - 1, 0);

/**
 * Note names of the scale, one letter per degree. When the root has two spellings
 * (C♯/D♭ …), the one with fewer accidentals wins (C♯ minor, D♭ major); ties go to flats.
 */
export function spellScale(rootPc: number, scale: ScaleType): string[] {
  const options = rootSpellings(rootPc).map((r) => spellFrom(r, scale));
  options.sort((a, b) => accidentalCount(a) - accidentalCount(b) || (a[0]!.includes("b") ? -1 : 1));
  return options[0]!;
}

/** "1 2 ♭3 4 5 ♭6 ♭7" style formula, from the degree of each tone. */
export function degreeLabel(interval: number, degree: number): string {
  const diff = wrap(interval - MAJOR_DEGREE[degree - 1]!);
  const acc = diff > 0 ? "♯".repeat(diff) : "♭".repeat(-diff);
  return `${acc}${degree}`;
}

export function scaleFormula(scale: ScaleType): string[] {
  return scale.tones.map(([i, d]) => degreeLabel(i, d));
}

/** Pitch classes in the scale, with their degree label and spelled name. */
export function scaleTones(rootPc: number, scale: ScaleType): { pc: number; interval: number; label: string; name: string }[] {
  const names = spellScale(rootPc, scale);
  return scale.tones.map(([interval, degree], i) => ({
    pc: pitchClass(rootPc + interval),
    interval,
    label: degreeLabel(interval, degree),
    name: names[i]!,
  }));
}
