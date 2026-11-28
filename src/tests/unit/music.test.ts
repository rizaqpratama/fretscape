import { describe, expect, it } from "vitest";
import { createDemoSong } from "@/engine/music/demo-songs";
import { compileFretscript, FretscriptError } from "@/engine/music/fretscript";
import { beatsBetween, buildMeasures, measureIndexAtTick, measureTicks } from "@/engine/music/measures";
import { intervalName, midiToFrequency, midiToName, nameToMidi, pitchClass } from "@/engine/music/pitch";
import { SongSchema } from "@/engine/music/schema";
import { TempoMap } from "@/engine/music/tempo-map";
import { STANDARD_TUNING } from "@/engine/fretboard/tuning";

describe("pitch", () => {
  it("converts MIDI numbers and names both ways", () => {
    expect(midiToName(60)).toBe("C4");
    expect(midiToName(40)).toBe("E2");
    expect(midiToName(61, { flats: true })).toBe("Db4");
    expect(midiToName(69, { octave: false })).toBe("A");
    expect(nameToMidi("E2")).toBe(40);
    expect(nameToMidi("c#4")).toBe(61);
    expect(nameToMidi("Bb3")).toBe(58);
    for (let m = 0; m < 128; m++) expect(nameToMidi(midiToName(m))).toBe(m);
  });
  it("rejects invalid names", () => {
    expect(() => nameToMidi("H2")).toThrow();
    expect(() => nameToMidi("C")).toThrow();
    expect(() => nameToMidi("G#9")).toThrow(/range/);
    expect(nameToMidi("G9")).toBe(127);
  });
  it("computes frequencies and intervals", () => {
    expect(midiToFrequency(69)).toBeCloseTo(440);
    expect(midiToFrequency(81)).toBeCloseTo(880);
    expect(midiToFrequency(40)).toBeCloseTo(82.407, 2);
    expect(pitchClass(-1)).toBe(11);
    expect(intervalName(57, 64)).toBe("5");
    expect(intervalName(57, 60)).toBe("b3");
  });
});

describe("TempoMap", () => {
  it("converts at a constant tempo", () => {
    const tm = new TempoMap([{ tick: 0, bpm: 120 }], 960);
    expect(tm.tickToSeconds(960)).toBeCloseTo(0.5);
    expect(tm.secondsToTick(2)).toBeCloseTo(3840);
  });
  it("handles tempo changes piecewise and round-trips", () => {
    const tm = new TempoMap(
      [
        { tick: 0, bpm: 120 },
        { tick: 3840, bpm: 60 },
      ],
      960,
    );
    expect(tm.tickToSeconds(3840)).toBeCloseTo(2);
    expect(tm.tickToSeconds(4800)).toBeCloseTo(3); // one beat at 60 bpm
    expect(tm.bpmAtTick(3839)).toBe(120);
    expect(tm.bpmAtTick(3840)).toBe(60);
    for (const t of [0, 100, 3839, 3840, 5000, 20000]) expect(tm.secondsToTick(tm.tickToSeconds(t))).toBeCloseTo(t, 6);
  });
  it("defaults a missing tick-0 tempo and dedups", () => {
    const tm = new TempoMap(
      [
        { tick: 960, bpm: 90 },
        { tick: 960, bpm: 100 },
      ],
      960,
    );
    expect(tm.events).toEqual([
      { tick: 0, bpm: 90 },
      { tick: 960, bpm: 100 },
    ]);
  });
});

describe("measures", () => {
  it("builds measures across time-signature changes", () => {
    const m = buildMeasures(
      [
        { tick: 0, numerator: 4, denominator: 4 },
        { tick: 3840, numerator: 6, denominator: 8 },
      ],
      3,
      960,
    );
    expect(m.map((x) => [x.startTick, x.durationTicks])).toEqual([
      [0, 3840],
      [3840, 2880],
      [6720, 2880],
    ]);
    expect(measureTicks(3, 4, 960)).toBe(2880);
    expect(measureIndexAtTick(m, 0)).toBe(0);
    expect(measureIndexAtTick(m, 3840)).toBe(1);
    expect(measureIndexAtTick(m, 99999)).toBe(2);
  });
  it("enumerates beats with downbeats", () => {
    const m = buildMeasures([{ tick: 0, numerator: 3, denominator: 4 }], 2, 960);
    const beats = [...beatsBetween(m, 0, 5760, 960)];
    expect(beats.map((b) => b.tick)).toEqual([0, 960, 1920, 2880, 3840, 4800]);
    expect(beats.filter((b) => b.beat === 0).map((b) => b.tick)).toEqual([0, 2880]);
  });
});

describe("fretscript", () => {
  const base = { id: "t", title: "T", tempo: [{ measure: 0, bpm: 120 }] };
  it("compiles notes, chords, durations and techniques", () => {
    const song = compileFretscript({
      ...base,
      tracks: [
        {
          id: "g",
          name: "G",
          tuning: STANDARD_TUNING,
          measures: [":8 3/5@1 3/7h@3 :4 3/7> 3/9 :4 [6/0 5/2 4/2]"],
        },
      ],
    });
    const n = song.tracks[0]!.notes;
    expect(n).toHaveLength(7);
    expect(n[0]).toMatchObject({ string: 2, fret: 5, midiNote: 60, startTick: 0, durationTicks: 480, finger: 1 });
    expect(n[1]!.techniques).toEqual([{ type: "hammer-on" }]);
    expect(n[2]!.techniques).toEqual([{ type: "slide", style: "legato", toFret: 9 }]);
    expect(n[4]!.startTick).toBe(2880);
    expect(n.slice(4).map((x) => x.string)).toEqual([5, 4, 3]);
  });
  it("supports dotted notes and triplets", () => {
    const song = compileFretscript({
      ...base,
      tracks: [{ id: "g", name: "G", tuning: STANDARD_TUNING, measures: [":4. 1/0 :8 1/1 :8t 1/0 1/1 1/2 :4 1/3"] }],
    });
    const n = song.tracks[0]!.notes;
    expect(n.map((x) => x.startTick)).toEqual([0, 1440, 1920, 2240, 2560, 2880]);
    expect(n[2]!.tuplet).toEqual({ numerator: 3, denominator: 2 });
  });
  it("rejects malformed measures with a located error", () => {
    const mk = (m: string) => () =>
      compileFretscript({ ...base, tracks: [{ id: "g", name: "G", tuning: STANDARD_TUNING, measures: [m] }] });
    expect(mk(":4 1/0 1/0 1/0")).toThrow(/expected 3840/);
    expect(mk(":4 9/0 1/0 1/0 1/0")).toThrow(FretscriptError);
    expect(mk(":4 1/5 1/3h 1/0 1/0")).toThrow(/hammer-on must go up/);
    expect(mk(":2 [1/0 1/2] r")).toThrow(/two notes/);
    expect(mk(":4 1/0> r r r")).toThrow(/no target/);
    expect(mk(":4 1/0 1/0 1/0 zz")).toThrow(/unknown token/);
  });
});

describe("demo song", () => {
  const song = createDemoSong();
  it("is a valid normalized song", () => {
    expect(SongSchema.safeParse(song).success).toBe(true);
    expect(song.tracks.map((t) => t.id)).toEqual(["lead", "rhythm"]);
    expect(song.measures).toHaveLength(8);
    expect(song.tempoMap.length).toBe(3);
  });
  it("keeps midi = tuning + fret for every note", () => {
    for (const t of song.tracks) for (const n of t.notes) expect(n.midiNote).toBe(t.tuning[n.string]! + n.fret);
  });
  it("contains the MVP techniques", () => {
    const types = new Set(song.tracks.flatMap((t) => t.notes.flatMap((n) => n.techniques.map((x) => x.type))));
    for (const t of ["hammer-on", "pull-off", "slide"]) expect(types.has(t as never)).toBe(true);
  });
});

describe("fretscript modifiers (regression)", () => {
  it("reads pm as palm mute, not a pull-off", () => {
    const song = compileFretscript({
      id: "pm",
      title: "PM",
      tempo: [{ measure: 0, bpm: 120 }],
      tracks: [{ id: "g", name: "G", tuning: STANDARD_TUNING, measures: [":4 6/0pm 6/0pm 6/3b2 6/5*"] }],
    });
    const t = song.tracks[0]!.notes.map((n) => n.techniques.map((x) => x.type));
    expect(t).toEqual([["palm-mute"], ["palm-mute"], ["bend"], ["harmonic"]]);
  });
});
