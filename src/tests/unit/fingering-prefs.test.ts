import { describe, expect, it } from "vitest";
import {
  DEFAULT_FINGERING_UI,
  isDefaultFingeringUi,
  stretchWeightFor,
  toEnginePreferences,
} from "@/features/fingering/preferences";
import { DEFAULT_PREFERENCES } from "@/engine/fingering";

describe("fingering UI preferences", () => {
  it("defaults map onto the engine defaults", () => {
    const p = toEnginePreferences(DEFAULT_FINGERING_UI);
    expect(p.openStrings).toBe(DEFAULT_PREFERENCES.openStrings);
    expect(p.familiarShapes).toBe(DEFAULT_PREFERENCES.familiarShapes);
    expect(p.stretchWeight).toBeCloseTo(DEFAULT_PREFERENCES.stretchWeight, 6);
    expect(p.anchorPosition).toBeUndefined();
    expect(isDefaultFingeringUi(DEFAULT_FINGERING_UI)).toBe(true);
  });
  it("stretch slider is monotonic from 'avoid' to 'freely'", () => {
    expect(stretchWeightFor(0)).toBeCloseTo(6);
    expect(stretchWeightFor(1)).toBeCloseTo(0.3);
    for (let v = 0; v < 0.95; v += 0.1) expect(stretchWeightFor(v + 0.1)).toBeLessThan(stretchWeightFor(v));
    expect(stretchWeightFor(0.5)).toBe(1.5);
  });
  it("target position 0 means automatic; otherwise it anchors the hand", () => {
    expect(toEnginePreferences({ ...DEFAULT_FINGERING_UI, targetPosition: 7 })).toMatchObject({ anchorPosition: 7 });
    expect(isDefaultFingeringUi({ ...DEFAULT_FINGERING_UI, targetPosition: 7 })).toBe(false);
  });
  it("clamps out-of-range values", () => {
    const p = toEnginePreferences({ openStrings: 5, targetPosition: 0, stretches: 2, familiarShapes: -1 });
    expect(p.openStrings).toBe(1);
    expect(p.familiarShapes).toBe(0);
    expect(p.stretchWeight).toBeCloseTo(0.3);
  });
});
