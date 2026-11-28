/**
 * Physical fretboard geometry. Units are whatever `scaleLength` is in
 * (the 3D scene uses decimetres: 6.48 = a 648 mm / 25.5" scale).
 */

export const DEFAULT_SCALE_LENGTH = 6.48;

/** Distance from the nut to fret `n`: L × (1 − 2^(−n/12)). Fret 0 is the nut. */
export function fretDistance(scaleLength: number, fret: number): number {
  if (fret < 0) throw new Error("fret must be >= 0");
  return scaleLength * (1 - Math.pow(2, -fret / 12));
}

/** Positions of the nut (index 0) and every fret wire up to `fretCount`. */
export function fretPositions(scaleLength: number, fretCount: number): number[] {
  return Array.from({ length: fretCount + 1 }, (_, n) => fretDistance(scaleLength, n));
}

/**
 * Where a fingertip (and therefore a note marker) sits for `fret`: just behind the fret
 * wire, `bias` of the way from the previous wire. Open strings sit just behind the nut.
 */
export function noteMarkerPosition(scaleLength: number, fret: number, bias = 0.62): number {
  if (fret === 0) return -0.12 * (fretDistance(scaleLength, 1) - 0);
  const a = fretDistance(scaleLength, fret - 1);
  const b = fretDistance(scaleLength, fret);
  return a + (b - a) * bias;
}

export interface StringLayout {
  /** Spread between outermost strings at the nut. */
  nutSpread: number;
  /** Spread between outermost strings at the bridge saddle. */
  bridgeSpread: number;
}

export const DEFAULT_STRING_LAYOUT: StringLayout = { nutSpread: 0.35, bridgeSpread: 0.52 };

/**
 * Lateral offset of string `index` (0 = highest pitch) at distance `x` from the nut.
 * Highest string is negative (far side), lowest positive (near side): the standard
 * "player looking down" diagram with high e on top.
 */
export function stringOffset(
  index: number,
  stringCount: number,
  x: number,
  scaleLength: number,
  layout: StringLayout = DEFAULT_STRING_LAYOUT,
): number {
  if (stringCount < 2) return 0;
  const t = Math.min(Math.max(x / scaleLength, 0), 1);
  const spread = layout.nutSpread + (layout.bridgeSpread - layout.nutSpread) * t;
  return -spread / 2 + (spread * index) / (stringCount - 1);
}

/** Frets that traditionally carry inlays; 12 and 24 are double dots. */
export function inlayFrets(fretCount: number): { fret: number; double: boolean }[] {
  // The pattern repeats every octave: 3 5 7 9 single, 12 double.
  const singles = [3, 5, 7, 9];
  const out: { fret: number; double: boolean }[] = [];
  for (let f = 1; f <= fretCount; f++) {
    if (f % 12 === 0) out.push({ fret: f, double: true });
    else if (singles.includes(f % 12)) out.push({ fret: f, double: false });
  }
  return out;
}
