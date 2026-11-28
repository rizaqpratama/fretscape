import { midiToName, nameToMidi } from "../music/pitch";

export interface TuningPreset {
  id: string;
  name: string;
  /** Highest string first (matches tab and Track.tuning). */
  notes: string[];
}

export const TUNING_PRESETS: TuningPreset[] = [
  { id: "standard", name: "Standard (E A D G B E)", notes: ["E4", "B3", "G3", "D3", "A2", "E2"] },
  { id: "eb-standard", name: "E♭ Standard", notes: ["Eb4", "Bb3", "Gb3", "Db3", "Ab2", "Eb2"] },
  { id: "d-standard", name: "D Standard", notes: ["D4", "A3", "F3", "C3", "G2", "D2"] },
  { id: "drop-d", name: "Drop D", notes: ["E4", "B3", "G3", "D3", "A2", "D2"] },
  { id: "drop-c", name: "Drop C", notes: ["D4", "A3", "F3", "C3", "G2", "C2"] },
  { id: "dadgad", name: "DADGAD", notes: ["D4", "A3", "G3", "D3", "A2", "D2"] },
  { id: "open-g", name: "Open G", notes: ["D4", "B3", "G3", "D3", "G2", "D2"] },
  { id: "open-d", name: "Open D", notes: ["D4", "A3", "F#3", "D3", "A2", "D2"] },
];

export const STANDARD_TUNING: number[] = TUNING_PRESETS[0]!.notes.map(nameToMidi);

export function tuningFromNames(notes: readonly string[]): number[] {
  return notes.map(nameToMidi);
}

export function tuningToNames(tuning: readonly number[]): string[] {
  return tuning.map((m) => midiToName(m));
}

/** Short label like "E A D G B E" (lowest string first, the way players say it). */
export function tuningLabel(tuning: readonly number[]): string {
  return [...tuning]
    .reverse()
    .map((m) => midiToName(m, { octave: false }))
    .join(" ");
}

export function findPreset(tuning: readonly number[]): TuningPreset | undefined {
  return TUNING_PRESETS.find(
    (p) => p.notes.length === tuning.length && p.notes.every((n, i) => nameToMidi(n) === tuning[i]),
  );
}
