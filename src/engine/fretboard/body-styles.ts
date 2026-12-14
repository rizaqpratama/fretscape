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

export type GuitarStyle = "classic" | "s-style" | "t-style" | "single-cut" | "acoustic";
export type BodyFinish = "sunburst" | "black" | "cream" | "red" | "seafoam" | "midnight";
export type PickguardColor = "white" | "black" | "mint";
export type FingerboardWood = "rosewood" | "maple";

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
  selector?: Pt & { angle: number };
  jack?: Pt;
  /** Acoustic soundhole (when present, renders soundhole, rosette and acoustic bridge). */
  soundhole?: Pt & { radius: number };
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
  /** Tuner layout on the headstock (default "inline"). */
  headstockStyle?: "inline" | "3+3" | "slotted";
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

/**
 * T-style: classic single-cutaway slab body (25.5" scale, ~16.0" × 12.75").
 * Rounded bass shoulder (no upper horn), single treble cutaway, two single-coil pickups
 * (neck + slanted bridge), two knobs + inline selector on the treble side, and our own
 * generic swept headstock.
 */
export const T_STYLE: BodySpec = {
  outline: [
    // Start at neck pocket (bass side), go clockwise around bass shoulder → tail → treble bout → cutaway
    { u: -8.6, v: 1.1 },
    { u: -9.8, v: 1.8 },
    { u: -10.5, v: 3.1 },
    { u: -10.2, v: 4.5 },
    { u: -8.9, v: 5.4 },
    { u: -6.8, v: 5.5 },
    { u: -4.8, v: 4.9 }, // bass waist
    { u: -2.4, v: 5.4 },
    { u: 0.4, v: 6.2 }, // bass lower bout
    { u: 3.0, v: 6.35 },
    { u: 5.0, v: 5.3 },
    { u: 6.0, v: 3.0 },
    { u: 6.2, v: 0.0 }, // tail
    { u: 6.0, v: -3.0 },
    { u: 5.0, v: -5.3 },
    { u: 3.0, v: -6.35 }, // treble lower bout
    { u: 0.4, v: -6.2 },
    { u: -2.4, v: -5.3 },
    { u: -4.7, v: -4.8 }, // treble waist
    { u: -6.8, v: -5.4 },
    { u: -8.8, v: -5.3 },
    { u: -10.1, v: -4.3 }, // treble horn tip
    { u: -9.9, v: -3.1 },
    { u: -8.6, v: -2.6 }, // cutaway inner curve
    { u: -7.7, v: -2.0 },
    { u: -7.7, v: -1.1 }, // treble neck pocket
  ],
  pickguard: [
    // Compact curve on the bass (+v) side, extending downward into the treble (-v) cutaway
    { u: -8.3, v: 1.15 },
    { u: -8.6, v: 2.2 },
    { u: -7.5, v: 2.8 },
    { u: -5.4, v: 2.6 },
    { u: -3.2, v: 2.2 },
    { u: -1.6, v: 1.8 },
    { u: -1.5, v: -1.6 },
    { u: -2.2, v: -2.3 },
    { u: -3.2, v: -3.4 },
    { u: -5.2, v: -3.8 },
    { u: -7.4, v: -3.6 },
    { u: -8.4, v: -2.9 },
    { u: -7.7, v: -2.1 },
    { u: -7.6, v: -1.15 },
  ],
  pickups: [
    // Neck single-coil (mounted in pickguard)
    { u: -5.75, v: 0, angle: 0, length: 2.6, width: 0.65 },
    // Bridge single-coil (slanted, just ahead of saddles)
    { u: -1.35, v: 0, angle: 8, length: 2.85, width: 0.72 },
  ],
  knobs: [
    { u: 0.5, v: -3.1 },
    { u: 2.0, v: -3.1 },
  ],
  selector: { u: -1.0, v: -3.1, angle: 0 },
  jack: { u: 3.5, v: -4.4 },
  screws: [
    { u: -8.1, v: 2.0 },
    { u: -5.5, v: 2.3 },
    { u: -2.0, v: 1.6 },
    { u: -2.0, v: -1.8 },
    { u: -4.8, v: -3.4 },
    { u: -7.4, v: -3.2 },
  ],
  strapButtons: [
    { u: 6.2, v: 0 },
    { u: -10.3, v: 3.8 },
  ],
  bridge: { front: -0.45, back: 1.05, halfWidth: 1.5 },
  thickness: 1.75,
  edgeRadius: 0.25,
  frets: 22,
  headstock: S_STYLE.headstock.map((p) => ({ ...p })),
  tuners: S_STYLE.tuners.map((p) => ({ ...p })),
};

/**
 * Carved single-cut: classic single-cutaway dual-humbucker proportions (~14.8" body length from
 * upper bout to tail, 13.0" lower bout, 7.4" waist, 9.3" upper bout, 24 frets). Smooth rounded
 * bass upper bout with toggle switch, compact treble cutaway horn, treble-side pickguard, two
 * humbuckers, four knobs in a 2×2 diamond, and a generic symmetrical 3+3 headstock.
 */
export const SINGLE_CUT: BodySpec = {
  outline: [
    // Neck pocket (bass side, ~fret 17) → smooth rounded bass upper bout → waist → broad lower bout → tail
    { u: -7.8, v: 1.15 },
    { u: -8.1, v: 2.3 },
    { u: -7.7, v: 3.55 },
    { u: -6.8, v: 4.45 },
    { u: -5.6, v: 4.65 }, // bass upper bout
    { u: -4.2, v: 4.2 },
    { u: -2.6, v: 3.7 }, // bass waist (7.4" wide)
    { u: -0.9, v: 4.45 },
    { u: 0.9, v: 5.85 },
    { u: 2.4, v: 6.5 }, // bass lower bout (13.0" wide)
    { u: 4.1, v: 6.15 },
    { u: 5.5, v: 4.85 },
    { u: 6.35, v: 2.75 },
    { u: 6.6, v: 0.0 }, // tail
    { u: 6.35, v: -2.75 },
    { u: 5.5, v: -4.85 },
    { u: 4.1, v: -6.15 },
    { u: 2.4, v: -6.5 }, // treble lower bout
    { u: 0.9, v: -5.85 },
    { u: -0.9, v: -4.45 },
    { u: -2.6, v: -3.7 }, // treble waist
    { u: -4.2, v: -4.2 },
    { u: -5.9, v: -4.55 },
    { u: -7.2, v: -4.2 },
    { u: -7.9, v: -3.45 }, // treble cutaway horn tip
    { u: -7.7, v: -2.75 },
    { u: -6.9, v: -2.3 }, // cutaway inner curve
    { u: -6.5, v: -1.65 },
    { u: -6.5, v: -1.15 }, // treble neck pocket
  ],
  // Classic single-cut pickguard sitting on the treble (-v) side beside the pickups
  pickguard: [
    { u: -5.9, v: -1.55 },
    { u: -5.8, v: -2.55 },
    { u: -4.8, v: -3.35 },
    { u: -3.0, v: -3.35 },
    { u: -1.4, v: -2.9 },
    { u: -0.8, v: -2.0 },
    { u: -0.8, v: -1.55 },
  ],
  pickups: [
    // Neck humbucker (clears a 24-fret fingerboard)
    { u: -4.85, v: 0, angle: 0, length: 2.75, width: 1.45 },
    // Bridge humbucker
    { u: -1.55, v: 0, angle: 0, length: 2.75, width: 1.45 },
  ],
  knobs: [
    { u: 0.5, v: -3.1 },
    { u: 2.0, v: -2.6 },
    { u: 1.4, v: -4.3 },
    { u: 2.9, v: -3.8 },
  ],
  selector: { u: -6.6, v: 3.1, angle: 0 },
  jack: { u: 4.0, v: -4.7 },
  screws: [
    { u: -5.5, v: -2.0 },
    { u: -3.2, v: -3.0 },
    { u: -1.1, v: -1.8 },
  ],
  strapButtons: [
    { u: 6.6, v: 0 },
    { u: -7.8, v: 3.3 },
  ],
  bridge: { front: -0.35, back: 1.45, halfWidth: 1.65 },
  thickness: 2.0,
  edgeRadius: 0.35,
  frets: 24,
  // Generic symmetrical 3+3 headstock (original outline, no trademarked open-book notch)
  headstock: [
    { u: 0, v: 0.885 },
    { u: -0.5, v: 0.95 },
    { u: -1.4, v: 1.35 },
    { u: -3.6, v: 1.52 },
    { u: -5.8, v: 1.46 },
    { u: -6.5, v: 1.1 },
    { u: -6.7, v: 0.0 },
    { u: -6.5, v: -1.1 },
    { u: -5.8, v: -1.46 },
    { u: -3.6, v: -1.52 },
    { u: -1.4, v: -1.35 },
    { u: -0.5, v: -0.95 },
    { u: 0, v: -0.885 },
  ],
  tuners: [
    { u: -1.8, v: 1.05 },
    { u: -3.5, v: 1.12 },
    { u: -5.2, v: 1.05 },
    { u: -1.8, v: -1.05 },
    { u: -3.5, v: -1.12 },
    { u: -5.2, v: -1.05 },
  ],
  headstockStyle: "3+3",
};

/**
 * Acoustic dreadnought: classic 14-fret-to-body dreadnought (~20.0" long, 15.6" lower bout,
 * 10.8" waist, 11.5" upper bout, 4.2" deep, 20 frets). Round soundhole with rosette, teardrop
 * treble-side pickguard, rosewood bridge, and a generic symmetrical 3+3 headstock.
 */
export const ACOUSTIC: BodySpec = {
  outline: [
    // Neck joint at 14th fret (~u = -11.35) → upper bout → subtle dreadnought waist → wide lower bout → tail
    { u: -11.35, v: 1.15 },
    { u: -11.3, v: 3.1 },
    { u: -10.5, v: 4.8 },
    { u: -8.6, v: 5.75 }, // bass upper bout (11.5" wide)
    { u: -6.2, v: 5.65 },
    { u: -3.8, v: 5.35 }, // bass waist (10.7" wide)
    { u: -1.0, v: 6.4 },
    { u: 1.8, v: 7.55 },
    { u: 3.8, v: 7.8 }, // bass lower bout (15.6" wide)
    { u: 6.2, v: 7.1 },
    { u: 7.8, v: 5.2 },
    { u: 8.5, v: 2.6 },
    { u: 8.65, v: 0.0 }, // tail
    { u: 8.5, v: -2.6 },
    { u: 7.8, v: -5.2 },
    { u: 6.2, v: -7.1 },
    { u: 3.8, v: -7.8 }, // treble lower bout
    { u: 1.8, v: -7.55 },
    { u: -1.0, v: -6.4 },
    { u: -3.8, v: -5.35 }, // treble waist
    { u: -6.2, v: -5.65 },
    { u: -8.6, v: -5.75 }, // treble upper bout
    { u: -10.5, v: -4.8 },
    { u: -11.3, v: -3.1 },
    { u: -11.35, v: -1.15 },
  ],
  // Classic teardrop pickguard on the treble (-v) side of the soundhole
  pickguard: [
    { u: -7.8, v: -1.8 },
    { u: -7.0, v: -2.5 },
    { u: -5.6, v: -2.55 },
    { u: -4.2, v: -2.0 },
    { u: -2.8, v: -2.2 },
    { u: -2.0, v: -3.4 },
    { u: -2.4, v: -4.6 },
    { u: -4.2, v: -4.9 },
    { u: -6.4, v: -4.4 },
    { u: -7.7, v: -3.2 },
  ],
  pickups: [],
  knobs: [],
  soundhole: { u: -5.5, v: 0, radius: 1.95 },
  strapButtons: [{ u: 8.65, v: 0 }],
  bridge: { front: -0.5, back: 0.95, halfWidth: 3.0 },
  thickness: 4.2,
  edgeRadius: 0.12,
  frets: 20,
  headstock: SINGLE_CUT.headstock.map((p) => ({ ...p })),
  tuners: [
    { u: -2.0, v: 0.6 },
    { u: -3.5, v: 0.6 },
    { u: -5.0, v: 0.6 },
    { u: -2.0, v: -0.6 },
    { u: -3.5, v: -0.6 },
    { u: -5.0, v: -0.6 },
  ],
  headstockStyle: "slotted",
};

export function bodySpec(style: GuitarStyle): BodySpec | null {
  if (style === "s-style") return S_STYLE;
  if (style === "t-style") return T_STYLE;
  if (style === "single-cut") return SINGLE_CUT;
  if (style === "acoustic") return ACOUSTIC;
  return null;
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

export const FINGERBOARDS: Record<FingerboardWood, { label: string; color: string; inlay: string; glossy?: boolean }> = {
  rosewood: { label: "Rosewood", color: "#3a2418", inlay: "#ddd3bc" },
  maple: { label: "Maple", color: "#d8ae6e", inlay: "#1c1814", glossy: true },
};
