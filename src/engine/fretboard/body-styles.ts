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

import { PLAN_BODY, PLAN_JACK_PLATE, PLAN_KNOBS, PLAN_PICKGUARD, PLAN_PICKUPS, PLAN_SCREWS, PLAN_SELECTOR, PLAN_STRAP_BUTTONS } from "./s-style-plan";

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
  /** Pickup selector slot (angle: scene rotation about y, degrees). */
  selector: Pt & { angle: number };
  jack: Pt;
  /** Jack plate outline (e.g. an angled oval), when it is not a plain round socket. */
  jackPlate?: Pt[];
  /** Pickguard / hardware screws. */
  screws?: Pt[];
  strapButtons?: Pt[];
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

const pt = ([u, v]: readonly [number, number]): Pt => ({ u, v });

/**
 * S-style: offset double cutaway with the long, slender bass horn reaching the 12th fret, deep
 * cutaways (the body meets the neck around fret 16 on the bass side, 19 on the treble side), a
 * broad round lower bout, a large pickguard, three single coils (the bridge one slanted),
 * a tremolo bridge, three knobs and a diagonal selector on the treble side, and an angled jack plate.
 * Body and hardware positions are measured from a 1:1 plan (see s-style-plan.ts); the
 * headstock is a generic in-line shape of our own.
 */
export const S_STYLE: BodySpec = {
  outline: PLAN_BODY.map(pt),
  pickguard: PLAN_PICKGUARD.map(pt),
  pickups: PLAN_PICKUPS.map((p) => ({ ...p })),
  knobs: PLAN_KNOBS.map(pt),
  selector: { ...PLAN_SELECTOR },
  jack: centroid(PLAN_JACK_PLATE.map(pt)),
  jackPlate: PLAN_JACK_PLATE.map(pt),
  screws: PLAN_SCREWS.map(pt),
  strapButtons: PLAN_STRAP_BUTTONS.map(pt),
  bridge: { front: -0.42, back: 1.15, halfWidth: 1.42 },
  thickness: 1.75,
  edgeRadius: 0.4,
  frets: 22,
  // Our own "swept" in-line headstock: a long straight bass edge carrying the tuners, a
  // treble edge that tapers in one line to a tip angled toward the bass side. (Not the plan's
  // headstock: that silhouette is a registered trademark.)
  headstock: [
    // exactly the neck's width at the nut (the neck then flows in without a step)
    { u: 0, v: 0.885 },
    { u: -0.4, v: 0.9 },
    { u: -1.0, v: 1.04 },
    { u: -1.8, v: 1.2 },
    { u: -3.8, v: 1.27 },
    { u: -6.0, v: 1.22 },
    { u: -7.1, v: 1.04 },
    { u: -7.7, v: 0.72 },
    { u: -7.82, v: 0.42 },
    { u: -7.5, v: 0.2 },
    { u: -6.8, v: -0.04 },
    { u: -5.5, v: -0.34 },
    { u: -3.9, v: -0.52 },
    { u: -2.4, v: -0.55 },
    { u: -1.4, v: -0.64 },
    { u: -0.7, v: -0.8 },
    { u: -0.3, v: -0.87 },
    { u: 0, v: -0.885 },
  ],
  tuners: [0, 1, 2, 3, 4, 5].map((i) => ({ u: -1.45 - i * 1.0, v: 0.72 })),
};

function centroid(poly: readonly Pt[]): Pt {
  const n = poly.length;
  return { u: poly.reduce((a, p) => a + p.u, 0) / n, v: poly.reduce((a, p) => a + p.v, 0) / n };
}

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
