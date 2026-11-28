import { describe, expect, it } from "vitest";
import { estimatePitch, renderPluck } from "@/engine/audio/karplus-strong";
import { midiToFrequency } from "@/engine/music/pitch";

describe("Karplus-Strong synthesis", () => {
  it.each([40, 45, 52, 64, 76, 88])("renders MIDI %i in tune (within 10 cents)", (midi) => {
    const sr = 48000;
    const f = midiToFrequency(midi);
    const buf = renderPluck(f, sr, 0.5);
    const est = estimatePitch(buf.subarray(2000), sr);
    const cents = 1200 * Math.log2(est / f);
    expect(Math.abs(cents)).toBeLessThan(10);
  });

  it("decays and never clips", () => {
    const buf = renderPluck(110, 44100, 3);
    const rms = (a: number, b: number) => {
      let s = 0;
      for (let i = a; i < b; i++) s += buf[i]! ** 2;
      return Math.sqrt(s / (b - a));
    };
    expect(rms(0, 4410)).toBeGreaterThan(rms(88200, 92610) * 3);
    expect(buf.reduce((m, v) => Math.max(m, Math.abs(v)), 0)).toBeLessThanOrEqual(1);
    expect(Math.abs(buf[buf.length - 1]!)).toBe(0);
  });

  it("is deterministic for a given seed", () => {
    expect(renderPluck(220, 8000, 0.1, { seed: 3 })).toEqual(renderPluck(220, 8000, 0.1, { seed: 3 }));
  });
});
