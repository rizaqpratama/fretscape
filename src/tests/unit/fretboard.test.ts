import { describe, expect, it } from "vitest";
import {
  fretDistance,
  fretPositions,
  inlayFrets,
  noteMarkerPosition,
  stringOffset,
} from "@/engine/fretboard/geometry";
import { midiAt, positionsForMidi, retunedMidi } from "@/engine/fretboard/mapping";
import {
  findPreset,
  STANDARD_TUNING,
  TUNING_PRESETS,
  tuningFromNames,
  tuningLabel,
} from "@/engine/fretboard/tuning";

describe("fret geometry", () => {
  const L = 648;
  it("uses the equal-temperament fret formula", () => {
    expect(fretDistance(L, 0)).toBe(0);
    expect(fretDistance(L, 12)).toBeCloseTo(L / 2);
    expect(fretDistance(L, 24)).toBeCloseTo((L * 3) / 4);
    expect(fretDistance(L, 1)).toBeCloseTo(36.37, 2);
    expect(() => fretDistance(L, -1)).toThrow();
  });
  it("fret spacing shrinks monotonically", () => {
    const p = fretPositions(L, 24);
    expect(p).toHaveLength(25);
    for (let i = 2; i < p.length; i++) expect(p[i]! - p[i - 1]!).toBeLessThan(p[i - 1]! - p[i - 2]!);
  });
  it("places markers between the fret wires", () => {
    for (let f = 1; f <= 24; f++) {
      const x = noteMarkerPosition(L, f);
      expect(x).toBeGreaterThan(fretDistance(L, f - 1));
      expect(x).toBeLessThan(fretDistance(L, f));
    }
    expect(noteMarkerPosition(L, 0)).toBeLessThan(0);
  });
  it("tapers string spacing from nut to bridge", () => {
    const nut = stringOffset(5, 6, 0, L) - stringOffset(0, 6, 0, L);
    const bridge = stringOffset(5, 6, L, L) - stringOffset(0, 6, L, L);
    expect(nut).toBeCloseTo(0.35);
    expect(bridge).toBeCloseTo(0.52);
    expect(stringOffset(0, 6, 0, L)).toBeLessThan(stringOffset(5, 6, 0, L)); // high e on the far side
  });
  it("lists traditional inlays", () => {
    const i = inlayFrets(24);
    expect(i.map((x) => x.fret)).toEqual([3, 5, 7, 9, 12, 15, 17, 19, 21, 24]);
    expect(i.filter((x) => x.double).map((x) => x.fret)).toEqual([12, 24]);
  });
});

describe("tuning + mapping", () => {
  it("has a correct standard tuning, high string first", () => {
    expect(STANDARD_TUNING).toEqual([64, 59, 55, 50, 45, 40]);
    expect(tuningLabel(STANDARD_TUNING)).toBe("E A D G B E");
    expect(findPreset(tuningFromNames(["E4", "B3", "G3", "D3", "A2", "D2"]))?.id).toBe("drop-d");
    for (const p of TUNING_PRESETS) expect(tuningFromNames(p.notes)).toHaveLength(6);
  });
  it("maps string/fret to pitch", () => {
    expect(midiAt(STANDARD_TUNING, 5, 0)).toBe(40);
    expect(midiAt(STANDARD_TUNING, 4, 5)).toBe(50); // A string 5th fret = D3
    expect(() => midiAt(STANDARD_TUNING, 6, 0)).toThrow();
  });
  it("finds every position for a pitch, respecting fret count and capo", () => {
    const e4 = positionsForMidi(64, STANDARD_TUNING, 24);
    expect(e4).toEqual([
      { string: 0, fret: 0 },
      { string: 1, fret: 5 },
      { string: 2, fret: 9 },
      { string: 3, fret: 14 },
      { string: 4, fret: 19 },
      { string: 5, fret: 24 },
    ]);
    expect(positionsForMidi(64, STANDARD_TUNING, 12).length).toBe(3);
    expect(positionsForMidi(64, STANDARD_TUNING, 24, 2).map((p) => p.string)).toEqual([1, 2, 3, 4, 5]);
    expect(positionsForMidi(30, STANDARD_TUNING, 24)).toEqual([]);
  });
  it("supports alternate tunings and re-pitching", () => {
    const dropD = tuningFromNames(["E4", "B3", "G3", "D3", "A2", "D2"]);
    expect(midiAt(dropD, 5, 0)).toBe(38);
    expect(positionsForMidi(38, dropD, 24)).toEqual([{ string: 5, fret: 0 }]);
    const eb = tuningFromNames(["Eb4", "Bb3", "Gb3", "Db3", "Ab2", "Eb2"]);
    expect(retunedMidi(eb, 5, 3)).toBe(42);
  });
});
