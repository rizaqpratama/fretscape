export const SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;
export const FLAT_NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"] as const;

export type PitchClassName = (typeof SHARP_NAMES)[number];

export function pitchClass(midi: number): number {
  return ((midi % 12) + 12) % 12;
}

export function octaveOf(midi: number): number {
  return Math.floor(midi / 12) - 1;
}

/** 60 → "C4" (scientific pitch notation, MIDI 60 = middle C). */
export function midiToName(midi: number, opts: { flats?: boolean; octave?: boolean } = {}): string {
  const names = opts.flats ? FLAT_NAMES : SHARP_NAMES;
  const base = names[pitchClass(midi)]!;
  return opts.octave === false ? base : `${base}${octaveOf(midi)}`;
}

const LETTER: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** "E2" → 40, "C#4" → 61, "Bb3" → 58. Throws on invalid input. */
export function nameToMidi(name: string): number {
  const m = /^([A-Ga-g])([#b♯♭]{0,2})(-?\d+)$/.exec(name.trim());
  if (!m) throw new Error(`Invalid note name: "${name}"`);
  const letter = m[1]!.toUpperCase();
  let pc = LETTER[letter]!;
  for (const acc of m[2]!) pc += acc === "#" || acc === "♯" ? 1 : -1;
  const octave = Number(m[3]);
  const midi = (octave + 1) * 12 + pc;
  if (midi < 0 || midi > 127) throw new Error(`Note out of MIDI range: "${name}"`);
  return midi;
}

export function midiToFrequency(midi: number, a4 = 440): number {
  return a4 * Math.pow(2, (midi - 69) / 12);
}

export const INTERVAL_NAMES = ["1", "b2", "2", "b3", "3", "4", "b5", "5", "b6", "6", "b7", "7"] as const;

export function intervalName(rootMidi: number, midi: number): string {
  return INTERVAL_NAMES[pitchClass(midi - rootMidi)]!;
}
