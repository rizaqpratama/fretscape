import { FLAT_NAMES, pitchClass, SHARP_NAMES } from "../music/pitch";

/**
 * Chord qualities as intervals above the root (semitones), with which tones a voicing must
 * contain to still sound like that chord. The fifth is optional where it does not define the
 * quality (the usual practice on guitar).
 */
export interface ChordQuality {
  id: string;
  /** Suffix in chord symbols: "" (major), "m", "7", "maj7", … */
  symbol: string;
  name: string;
  intervals: number[];
  /** Intervals that must be present (root is always required). */
  required: number[];
  group: "triad" | "seventh" | "suspended" | "power" | "extended";
}

export const CHORD_QUALITIES: readonly ChordQuality[] = [
  { id: "maj", symbol: "", name: "Major", intervals: [0, 4, 7], required: [0, 4], group: "triad" },
  { id: "min", symbol: "m", name: "Minor", intervals: [0, 3, 7], required: [0, 3], group: "triad" },
  { id: "dim", symbol: "dim", name: "Diminished", intervals: [0, 3, 6], required: [0, 3, 6], group: "triad" },
  { id: "aug", symbol: "aug", name: "Augmented", intervals: [0, 4, 8], required: [0, 4, 8], group: "triad" },
  { id: "7", symbol: "7", name: "Dominant 7th", intervals: [0, 4, 7, 10], required: [0, 4, 10], group: "seventh" },
  { id: "maj7", symbol: "maj7", name: "Major 7th", intervals: [0, 4, 7, 11], required: [0, 4, 11], group: "seventh" },
  { id: "m7", symbol: "m7", name: "Minor 7th", intervals: [0, 3, 7, 10], required: [0, 3, 10], group: "seventh" },
  { id: "m7b5", symbol: "m7♭5", name: "Half-diminished", intervals: [0, 3, 6, 10], required: [0, 3, 6, 10], group: "seventh" },
  { id: "dim7", symbol: "dim7", name: "Diminished 7th", intervals: [0, 3, 6, 9], required: [0, 3, 6, 9], group: "seventh" },
  { id: "6", symbol: "6", name: "Major 6th", intervals: [0, 4, 7, 9], required: [0, 4, 9], group: "extended" },
  { id: "m6", symbol: "m6", name: "Minor 6th", intervals: [0, 3, 7, 9], required: [0, 3, 9], group: "extended" },
  { id: "add9", symbol: "add9", name: "Add 9", intervals: [0, 2, 4, 7], required: [0, 2, 4], group: "extended" },
  { id: "9", symbol: "9", name: "Dominant 9th", intervals: [0, 2, 4, 7, 10], required: [0, 2, 4, 10], group: "extended" },
  { id: "sus2", symbol: "sus2", name: "Suspended 2nd", intervals: [0, 2, 7], required: [0, 2], group: "suspended" },
  { id: "sus4", symbol: "sus4", name: "Suspended 4th", intervals: [0, 5, 7], required: [0, 5], group: "suspended" },
  { id: "7sus4", symbol: "7sus4", name: "Dominant 7 sus4", intervals: [0, 5, 7, 10], required: [0, 5, 10], group: "suspended" },
  { id: "5", symbol: "5", name: "Power chord", intervals: [0, 7], required: [0, 7], group: "power" },
];

export function chordQuality(id: string): ChordQuality {
  const q = CHORD_QUALITIES.find((c) => c.id === id);
  if (!q) throw new Error(`Unknown chord quality "${id}"`);
  return q;
}

/** Keys that are conventionally spelled with flats. */
const FLAT_ROOTS = new Set([1, 3, 6, 8, 10]); // Db Eb Gb Ab Bb

export function rootName(pc: number): string {
  const p = pitchClass(pc);
  return FLAT_ROOTS.has(p) ? FLAT_NAMES[p]! : SHARP_NAMES[p]!;
}

export function chordSymbol(rootPc: number, quality: ChordQuality, bassPc?: number): string {
  const base = `${rootName(rootPc)}${quality.symbol}`;
  if (bassPc === undefined || pitchClass(bassPc) === pitchClass(rootPc)) return base;
  return `${base}/${spellChordTone(rootPc, pitchClass(bassPc - rootPc), quality)}`;
}

const LETTERS = ["C", "D", "E", "F", "G", "A", "B"] as const;
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];
/** Scale-degree steps (in letters) for each interval: 3rds are 2 letters up, 5ths 4, … */
const DEGREE_STEPS = [0, 1, 1, 2, 2, 3, 4, 4, 4, 5, 6, 6];

/**
 * Spell a chord tone by its scale degree from the root, so the 5th of B is F♯ (not G♭) and
 * the 3rd of A♭ is C. Diminished 7ths spell their ♭♭7 on the 7th letter.
 */
export function spellChordTone(rootPc: number, interval: number, quality?: ChordQuality): string {
  const root = rootName(rootPc);
  const rootLetter = LETTERS.indexOf(root[0] as (typeof LETTERS)[number]);
  const i = pitchClass(interval);
  const steps = quality?.id === "dim7" && i === 9 ? 6 : DEGREE_STEPS[i]!;
  const letter = (rootLetter + steps) % 7;
  const target = pitchClass(rootPc + i);
  let diff = target - LETTER_PC[letter]!;
  if (diff > 6) diff -= 12;
  if (diff < -6) diff += 12;
  const acc = diff > 0 ? "#".repeat(diff) : "b".repeat(-diff);
  return `${LETTERS[letter]}${acc}`;
}

export const INTERVAL_LABEL: Record<number, string> = {
  0: "R",
  1: "♭9",
  2: "9",
  3: "♭3",
  4: "3",
  5: "4",
  6: "♭5",
  7: "5",
  8: "♯5",
  9: "6",
  10: "♭7",
  11: "7",
};

/** Label for an interval inside a given chord (dim7's 9 is a ♭♭7, aug's 8 a ♯5, 6ths are 6). */
export function intervalLabel(interval: number, quality: ChordQuality): string {
  const i = pitchClass(interval);
  if (quality.id === "dim7" && i === 9) return "♭♭7";
  return INTERVAL_LABEL[i]!;
}

export type Inversion = "root" | "first" | "second" | "third" | "other";

/** Inversion from the interval of the bass note above the root. */
export function inversionOf(bassInterval: number, quality: ChordQuality): Inversion {
  const i = pitchClass(bassInterval);
  if (i === 0) return "root";
  if (i === 3 || i === 4 || ((quality.group === "suspended") && (i === 2 || i === 5))) return "first";
  if (i === 6 || i === 7 || i === 8) return "second";
  if (i === 9 || i === 10 || i === 11) return quality.intervals.includes(i) ? "third" : "other";
  return "other";
}

export const INVERSION_LABEL: Record<Inversion, string> = {
  root: "Root position",
  first: "1st inversion",
  second: "2nd inversion",
  third: "3rd inversion",
  other: "Other bass",
};
