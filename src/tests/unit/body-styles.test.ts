import { describe, expect, it } from "vitest";
import { fretFromBridge, insidePolygon, pickupCorners, S_STYLE, toScene } from "@/engine/fretboard/body-styles";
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
    for (const k of [...S.knobs, S.selector, S.jack, ...(S.jackPlate ?? []), ...(S.screws ?? [])]) expect(insidePolygon(k, S.outline)).toBe(true);
  });

  it("mounts pickups, knobs and selector on the pickguard, which stays clear of the bridge", () => {
    for (const p of S.pickups) for (const c of pickupCorners(p)) expect(insidePolygon(c, S.pickguard)).toBe(true);
    for (const k of [...S.knobs, S.selector]) expect(insidePolygon(k, S.pickguard)).toBe(true);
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
