/**
 * Guitar body styles as pure data (no Three.js), so their geometry can be unit-tested.
 *
 * Coordinates are inches in the guitar's own frame:
 *   u — along the strings, 0 at the bridge saddle line, negative toward the neck, positive toward the tail
 *   v — across the body, positive on the bass (low-E) side
 * `toScene` maps them into the fretboard scene (x along the neck from the nut, z across).
 *
 * Outlines are original drawings of generic body *types* (e.g. "S-style" = offset double
 * cutaway with three single coils). No trademarked names, logos or headstock silhouettes.
 */

export type GuitarStyle = "classic" | "s-style";
export type BodyFinish = "sunburst" | "black" | "cream" | "red" | "seafoam" | "midnight";
export type PickguardColor = "white" | "black" | "mint";

export interface Pt {
  u: number;
  v: number;
}

export interface PickupSpec {
  u: number;
  v: number;
  /** Rotation in degrees (positive turns the treble end toward the bridge). */
  angle: number;
  length: number;
  width: number;
}

export interface BodySpec {
  /** Closed outline, smoothed with a Catmull-Rom curve when rendered. */
  outline: Pt[];
  pickguard: Pt[];
  pickups: PickupSpec[];
  knobs: Pt[];
  /** Pickup selector. */
  selector: Pt & { angle: number };
  jack: Pt;
  /** Bridge plate: front/back edges along u and half-width across. */
  bridge: { front: number; back: number; halfWidth: number };
  /** Body thickness and edge radius (inches). */
  thickness: number;
  edgeRadius: number;
  /** Frets on the neck (the board ends just past the last one). */
  frets: number;
  /** Headstock outline in inches from the nut (u ≤ 0 toward the tuners), and the tuner posts. */
  headstock: Pt[];
  tuners: Pt[];
}

/** Inches → scene units for a scale length given in scene units (25.5" scale). */
export function inch(scaleLength: number): number {
  return scaleLength / 25.5;
}

/** Body point (bridge-relative) → scene x/z. */
export function toScene(p: Pt, scaleLength: number): { x: number; z: number } {
  const k = inch(scaleLength);
  return { x: scaleLength + p.u * k, z: p.v * k };
}

/** Headstock point (nut-relative) → scene x/z. */
export function headToScene(p: Pt, scaleLength: number): { x: number; z: number } {
  const k = inch(scaleLength);
  return { x: p.u * k, z: p.v * k };
}

/** Distance (inches) from the bridge saddles back to fret n on a 25.5" scale. */
export function fretFromBridge(n: number): number {
  return 25.5 * Math.pow(2, -n / 12);
}

/**
 * S-style: offset double cutaway, longer bass horn, contoured edges, a large pickguard with three
 * single-coil pickups (the bridge one slanted), a tremolo-type bridge plate, three knobs and a
 * selector on the treble side, the jack on the face, and an in-line headstock (generic shape).
 */
export const S_STYLE: BodySpec = {
  outline: [
    // neck pocket, bass side → bass horn → lower bout → tail
    { u: -6.6, v: 1.15 },
    { u: -7.3, v: 1.3 },
    { u: -8.2, v: 1.55 },
    { u: -9.2, v: 2.0 },
    { u: -10.0, v: 2.6 },
    { u: -10.4, v: 3.3 },
    { u: -10.2, v: 4.0 },
    { u: -9.3, v: 4.6 },
    { u: -7.8, v: 5.0 },
    { u: -6.0, v: 5.2 },
    { u: -4.6, v: 5.0 },
    { u: -3.4, v: 4.75 },
    { u: -1.8, v: 5.3 },
    { u: 0.3, v: 6.1 },
    { u: 2.4, v: 6.35 },
    { u: 4.3, v: 5.7 },
    { u: 5.5, v: 4.2 },
    { u: 5.9, v: 2.2 },
    { u: 5.95, v: 0 },
    // treble side, back toward the neck
    { u: 5.9, v: -2.2 },
    { u: 5.5, v: -4.2 },
    { u: 4.3, v: -5.65 },
    { u: 2.4, v: -6.25 },
    { u: 0.3, v: -5.95 },
    { u: -1.8, v: -5.1 },
    { u: -3.2, v: -4.55 },
    { u: -4.5, v: -4.75 },
    { u: -5.8, v: -4.85 },
    { u: -7.2, v: -4.5 },
    { u: -8.4, v: -3.7 },
    { u: -9.05, v: -2.95 },
    { u: -8.9, v: -2.3 },
    { u: -8.2, v: -1.8 },
    { u: -7.6, v: -1.5 },
    { u: -7.0, v: -1.25 },
    { u: -6.6, v: -1.15 },
  ],
  pickguard: [
    { u: -6.55, v: 1.3 },
    { u: -7.6, v: 1.75 },
    { u: -8.3, v: 2.5 },
    { u: -8.0, v: 3.3 },
    { u: -6.8, v: 3.85 },
    { u: -4.8, v: 3.95 },
    { u: -3.0, v: 3.7 },
    { u: -1.3, v: 3.55 },
    { u: -0.75, v: 2.3 },
    { u: -0.8, v: 1.6 },
    { u: -0.8, v: -1.6 },
    { u: -0.5, v: -1.85 },
    { u: 1.4, v: -1.85 },
    { u: 3.0, v: -2.0 },
    { u: 4.5, v: -2.6 },
    { u: 4.8, v: -3.6 },
    { u: 4.1, v: -4.55 },
    { u: 2.4, v: -5.1 },
    { u: 0.2, v: -4.95 },
    { u: -2.0, v: -4.3 },
    { u: -3.4, v: -3.95 },
    { u: -5.0, v: -3.9 },
    { u: -6.6, v: -3.6 },
    { u: -7.6, v: -2.6 },
    { u: -7.4, v: -1.6 },
    { u: -6.55, v: -1.3 },
  ],
  pickups: [
    { u: -5.95, v: 0, angle: 0, length: 3.3, width: 0.72 },
    { u: -3.85, v: 0, angle: 0, length: 3.3, width: 0.72 },
    { u: -1.6, v: 0, angle: 9, length: 3.3, width: 0.72 },
  ],
  knobs: [
    { u: 0.4, v: -2.75 },
    { u: 2.0, v: -3.3 },
    { u: 3.5, v: -3.75 },
  ],
  selector: { u: -0.95, v: -3.5, angle: 35 },
  jack: { u: 3.0, v: -5.45 },
  bridge: { front: -0.55, back: 1.25, halfWidth: 1.45 },
  thickness: 1.75,
  edgeRadius: 0.35,
  frets: 22,
  headstock: [
    { u: 0, v: 0.72 },
    { u: -0.9, v: 1.25 },
    { u: -4.0, v: 1.35 },
    { u: -6.6, v: 1.3 },
    { u: -7.6, v: 1.0 },
    { u: -7.9, v: 0.2 },
    { u: -7.4, v: -0.2 },
    { u: -4.6, v: -0.45 },
    { u: -1.6, v: -0.65 },
    { u: 0, v: -0.72 },
  ],
  tuners: [0, 1, 2, 3, 4, 5].map((i) => ({ u: -1.45 - i * 1.0, v: 0.75 })),
};

export function bodySpec(style: GuitarStyle): BodySpec | null {
  return style === "s-style" ? S_STYLE : null;
}

/** Even-odd point-in-polygon on the control points (the rendered curve passes through them). */
export function insidePolygon(p: Pt, poly: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.v > p.v !== b.v > p.v && p.u < ((b.u - a.u) * (p.v - a.v)) / (b.v - a.v) + a.u) inside = !inside;
  }
  return inside;
}

/** Corners of a pickup's rectangle. */
export function pickupCorners(p: PickupSpec): Pt[] {
  const a = (p.angle * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const hl = p.length / 2;
  const hw = p.width / 2;
  // Local: length along v, width along u. Positive angle turns the treble (−v) end toward +u.
  return [
    [-hw, -hl],
    [hw, -hl],
    [hw, hl],
    [-hw, hl],
  ].map(([du, dv]) => ({ u: p.u + du! * c - dv! * s, v: p.v + du! * s + dv! * c }));
}

export interface FinishColors {
  base: string;
  /** Sunburst only: centre colour. */
  center?: string;
  metallic?: boolean;
}

export const FINISHES: Record<BodyFinish, { label: string } & FinishColors> = {
  sunburst: { label: "Sunburst", base: "#1a0d06", center: "#e3a33c" },
  black: { label: "Black", base: "#0c0c0e" },
  cream: { label: "Cream", base: "#e8dfc6" },
  red: { label: "Red", base: "#b3201e" },
  seafoam: { label: "Seafoam", base: "#8fc7b4" },
  midnight: { label: "Midnight blue (metallic)", base: "#1b2a5c", metallic: true },
};

export const PICKGUARDS: Record<PickguardColor, { label: string; color: string }> = {
  white: { label: "White", color: "#f2efe6" },
  black: { label: "Black", color: "#121214" },
  mint: { label: "Mint", color: "#dfe8d6" },
};
