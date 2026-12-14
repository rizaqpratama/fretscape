import { describe, expect, it } from "vitest";
import { ACOUSTIC, bodySpec, FINGERBOARDS, fretFromBridge, insidePolygon, pickupCorners, S_STYLE, SINGLE_CUT, T_STYLE, toScene } from "@/engine/fretboard/body-styles";
import { DEFAULT_SCALE_LENGTH, fretDistance } from "@/engine/fretboard/geometry";

const S = S_STYLE;

describe("S-style body", () => {
  it("matches the published body size (≈ 18.1 × 12.7 in, from the 1:1 plan)", () => {
    const us = S.outline.map((p) => p.u);
    const vs = S.outline.map((p) => p.v);
    expect(Math.max(...us) - Math.min(...us)).toBeCloseTo(18.1, 1);
    expect(Math.max(...vs) - Math.min(...vs)).toBeCloseTo(12.74, 1);
  });

  it("has the S-style landmarks: bass horn to the 12th fret, neck joint near fret 16", () => {
    const fretAt = (u: number) => 12 * Math.log2(25.5 / -u);
    const hornTip = Math.min(...S.outline.map((p) => p.u));
    expect(fretAt(hornTip)).toBeGreaterThan(12);
    expect(fretAt(hornTip)).toBeLessThan(13.5);
    // where the outline meets the neck (|v| ≈ half the pocket width)
    const atNeck = (side: number) => S.outline.filter((p) => side * p.v > 0.9 && side * p.v < 1.25).map((p) => p.u);
    expect(fretAt(Math.min(...atNeck(1)))).toBeGreaterThan(15);
    expect(fretAt(Math.min(...atNeck(1)))).toBeLessThan(17.5);
    expect(fretAt(Math.min(...atNeck(-1)))).toBeGreaterThan(18);
    expect(fretAt(Math.min(...atNeck(-1)))).toBeLessThan(21);
  });

  it("has a longer bass horn than treble horn (offset double cutaway)", () => {
    const bassTip = Math.min(...S.outline.filter((p) => p.v > 0).map((p) => p.u));
    const trebleTip = Math.min(...S.outline.filter((p) => p.v < 0).map((p) => p.u));
    expect(bassTip).toBeLessThan(trebleTip - 1);
  });

  it("leaves the treble cutaway open beside the neck up to fret 18", () => {
    expect(insidePolygon({ u: -fretFromBridge(18), v: -1.4 }, S.outline)).toBe(false);
    expect(insidePolygon({ u: -fretFromBridge(15), v: 1.4 }, S.outline)).toBe(false);
  });

  it("holds the bridge, pickups, knobs, selector and jack on the body", () => {
    const b = S.bridge;
    for (const u of [b.front, b.back]) for (const v of [-b.halfWidth, b.halfWidth]) expect(insidePolygon({ u, v }, S.outline)).toBe(true);
    for (const p of S.pickups) for (const c of pickupCorners(p)) expect(insidePolygon(c, S.outline)).toBe(true);
    for (const k of [...S.knobs, S.selector!, S.jack!, ...(S.jackPlate ?? []), ...(S.screws ?? [])]) expect(insidePolygon(k, S.outline)).toBe(true);
  });

  it("mounts pickups, knobs and selector on the pickguard, which stays clear of the bridge", () => {
    for (const p of S.pickups) for (const c of pickupCorners(p)) expect(insidePolygon(c, S.pickguard)).toBe(true);
    for (const k of [...S.knobs, S.selector!]) expect(insidePolygon(k, S.pickguard)).toBe(true);
    for (const p of S.pickguard) expect(insidePolygon({ u: p.u * 0.995, v: p.v * 0.995 }, S.outline)).toBe(true);
    expect(insidePolygon({ u: 0.3, v: 0 }, S.pickguard)).toBe(false); // bridge plate area
  });

  it("puts the neck pickup behind the end of the fingerboard and the knobs off the pickups", () => {
    const boardEnd = -fretFromBridge(S.frets) + 0.3;
    const neck = S.pickups[0]!;
    expect(neck.u - neck.width / 2).toBeGreaterThan(boardEnd);
    for (const k of S.knobs) for (const p of S.pickups) expect(insidePolygon(k, pickupCorners(p))).toBe(false);
  });

  it("maps into the scene: bridge saddles at the scale length, frets line up with the fret formula", () => {
    const L = DEFAULT_SCALE_LENGTH;
    expect(toScene({ u: 0, v: 0 }, L).x).toBeCloseTo(L);
    expect(toScene({ u: -fretFromBridge(12), v: 0 }, L).x).toBeCloseTo(fretDistance(L, 12));
    expect(toScene({ u: -fretFromBridge(22), v: 0 }, L).x).toBeCloseTo(fretDistance(L, 22));
    expect(toScene({ u: 0, v: 1 }, L).z).toBeGreaterThan(0); // bass side = +z, like the low string
  });

  it("places six in-line tuners on the bass side of the headstock", () => {
    expect(S.tuners).toHaveLength(6);
    for (const t of S.tuners) {
      expect(t.v).toBeGreaterThan(0);
      expect(insidePolygon(t, S.headstock)).toBe(true);
    }
  });
});

describe("T-style body", () => {
  const T = T_STYLE;

  it("is returned by bodySpec('t-style') and has realistic single-cut dimensions", () => {
    expect(bodySpec("t-style")).toBe(T);
    const us = T.outline.map((p) => p.u);
    const vs = T.outline.map((p) => p.v);
    expect(Math.max(...us) - Math.min(...us)).toBeGreaterThan(15.5);
    expect(Math.max(...us) - Math.min(...us)).toBeLessThan(18);
    expect(Math.max(...vs) - Math.min(...vs)).toBeGreaterThan(12);
    expect(Math.max(...vs) - Math.min(...vs)).toBeLessThan(13.5);
  });

  it("has two pickups, bridge, knobs, selector, jack and pickguard inside the body", () => {
    expect(T.pickups).toHaveLength(2);
    const b = T.bridge;
    for (const u of [b.front, b.back]) for (const v of [-b.halfWidth, b.halfWidth]) expect(insidePolygon({ u, v }, T.outline)).toBe(true);
    for (const p of T.pickups) for (const c of pickupCorners(p)) expect(insidePolygon(c, T.outline)).toBe(true);
    for (const k of [...T.knobs, T.selector!, T.jack!, ...(T.screws ?? [])]) expect(insidePolygon(k, T.outline)).toBe(true);
    for (const p of T.pickguard) expect(insidePolygon({ u: p.u * 0.995, v: p.v * 0.995 }, T.outline)).toBe(true);
  });

  it("keeps the neck pickup clear of the 22-fret fingerboard and offers rosewood & maple boards", () => {
    const boardEnd = -fretFromBridge(T.frets) + 0.3;
    const neck = T.pickups[0]!;
    expect(neck.u - neck.width / 2).toBeGreaterThan(boardEnd);
    expect(FINGERBOARDS.rosewood.color).not.toBe(FINGERBOARDS.maple.color);
    expect(FINGERBOARDS.maple.glossy).toBe(true);
  });
});

describe("Carved single-cut body", () => {
  const LP = SINGLE_CUT;

  it("is returned by bodySpec('single-cut') with 24 frets and dual humbuckers", () => {
    expect(bodySpec("single-cut")).toBe(LP);
    expect(LP.frets).toBe(24);
    expect(LP.pickups).toHaveLength(2);
    expect(LP.knobs).toHaveLength(4);
    expect(LP.tuners).toHaveLength(6);
  });

  it("holds bridge, humbuckers, knobs, selector, jack and pickguard inside the outline", () => {
    const b = LP.bridge;
    for (const u of [b.front, b.back]) for (const v of [-b.halfWidth, b.halfWidth]) expect(insidePolygon({ u, v }, LP.outline)).toBe(true);
    for (const p of LP.pickups) for (const c of pickupCorners(p)) expect(insidePolygon(c, LP.outline)).toBe(true);
    for (const k of [...LP.knobs, LP.selector!, LP.jack!, ...(LP.screws ?? [])]) expect(insidePolygon(k, LP.outline)).toBe(true);
    for (const p of LP.pickguard) expect(insidePolygon({ u: p.u * 0.995, v: p.v * 0.995 }, LP.outline)).toBe(true);
    for (const t of LP.tuners) expect(insidePolygon(t, LP.headstock)).toBe(true);
  });

  it("keeps the neck humbucker clear of the 24-fret fingerboard", () => {
    const boardEnd = -fretFromBridge(24) + 0.3;
    const neck = LP.pickups[0]!;
    expect(neck.u - neck.width / 2).toBeGreaterThan(boardEnd);
  });
});

describe("Acoustic dreadnought body", () => {
  const A = ACOUSTIC;

  it("is returned by bodySpec('acoustic') with soundhole, bridge and pickguard inside the outline", () => {
    expect(bodySpec("acoustic")).toBe(A);
    expect(A.soundhole).toBeDefined();
    expect(A.pickups).toHaveLength(0);
    expect(A.knobs).toHaveLength(0);
    expect(insidePolygon(A.soundhole!, A.outline)).toBe(true);
    const b = A.bridge;
    for (const u of [b.front, b.back]) for (const v of [-b.halfWidth, b.halfWidth]) expect(insidePolygon({ u, v }, A.outline)).toBe(true);
    for (const p of A.pickguard) expect(insidePolygon({ u: p.u * 0.995, v: p.v * 0.995 }, A.outline)).toBe(true);
    for (const t of A.tuners) expect(insidePolygon(t, A.headstock)).toBe(true);
  });
});
