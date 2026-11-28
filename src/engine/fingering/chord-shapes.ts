import type { FretPosition } from "../fretboard/mapping";
import { STANDARD_TUNING } from "../fretboard/tuning";

/**
 * Familiar open-position chord shapes with the fingering teachers actually use.
 * Written low E → high e, like chord charts: frets ("x" = not played) and fingers
 * ("0" = open / unused). Frets are relative to the capo.
 *
 * Shapes are memorised, so players land on them easily even after a big shift, and they
 * often use different fingers on the same fret (Am: 2 and 3 on fret 2), which the generic
 * one-finger-per-fret hand model cannot express.
 */
export interface ChordShape {
  name: string;
  frets: string;
  fingers: string;
}

export const OPEN_CHORD_SHAPES: readonly ChordShape[] = [
  { name: "C", frets: "x32010", fingers: "032010" },
  { name: "C7", frets: "x32310", fingers: "032410" },
  { name: "D", frets: "xx0232", fingers: "000132" },
  { name: "Dm", frets: "xx0231", fingers: "000231" },
  { name: "D7", frets: "xx0212", fingers: "000213" },
  { name: "Dsus2", frets: "xx0230", fingers: "000130" },
  { name: "Dsus4", frets: "xx0233", fingers: "000134" },
  { name: "E", frets: "022100", fingers: "023100" },
  { name: "Em", frets: "022000", fingers: "023000" },
  { name: "E7", frets: "020100", fingers: "020100" },
  { name: "Em7", frets: "020000", fingers: "020000" },
  { name: "Esus4", frets: "022200", fingers: "023400" },
  { name: "Fmaj7", frets: "xx3210", fingers: "003210" },
  { name: "G", frets: "320003", fingers: "320004" },
  { name: "G7", frets: "320001", fingers: "320001" },
  { name: "A", frets: "x02220", fingers: "001230" },
  { name: "Am", frets: "x02210", fingers: "002310" },
  { name: "A7", frets: "x02020", fingers: "002030" },
  { name: "Am7", frets: "x02010", fingers: "002010" },
  { name: "Asus2", frets: "x02200", fingers: "001200" },
  { name: "Asus4", frets: "x02230", fingers: "001230" },
];

/** Minimum notes for a voicing to count as (part of) a shape: partial strums still count. */
export const MIN_SHAPE_NOTES = 3;

export interface ShapeMatch {
  shape: ChordShape;
  /** Finger per voicing note (undefined = open), aligned with the input voicing. */
  fingers: (number | undefined)[];
}

function isStandardTuning(tuning: readonly number[]): boolean {
  return tuning.length === 6 && tuning.every((m, i) => m === STANDARD_TUNING[i]);
}

/**
 * The familiar shape this voicing is (a subset of), if any. Only for standard tuning, since
 * the shapes are standard-tuning shapes; with a capo they are matched relative to it.
 */
export function matchChordShape(
  voicing: readonly FretPosition[],
  tuning: readonly number[],
  capo = 0,
  filter?: (shape: ChordShape) => boolean,
): ShapeMatch | null {
  if (voicing.length < MIN_SHAPE_NOTES || !isStandardTuning(tuning)) return null;
  for (const shape of OPEN_CHORD_SHAPES) {
    if (filter && !filter(shape)) continue;
    const fingers: (number | undefined)[] = [];
    let ok = true;
    for (const p of voicing) {
      // Chart index: 0 = low E = our string 5.
      const i = 5 - p.string;
      const f = shape.frets[i];
      if (f === undefined || f === "x" || Number(f) !== p.fret - capo) {
        ok = false;
        break;
      }
      const finger = Number(shape.fingers[i]);
      fingers.push(p.fret > capo && finger > 0 ? finger : undefined);
    }
    if (ok) return { shape, fingers };
  }
  return null;
}
