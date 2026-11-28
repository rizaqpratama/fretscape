import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compileTimeline } from "@/engine/playback/timeline";
import { midiToSong } from "@/parsers/midi/midi-to-song";
import { MidiParseError, parseMidi, writeMidi } from "@/parsers/midi/smf";

const fixture = new Uint8Array(readFileSync(new URL("../fixtures/fixture-melody.mid", import.meta.url)));

describe("SMF reader/writer", () => {
  it("round-trips notes, tempos, time signatures, names and programs", () => {
    const bytes = writeMidi({
      ppq: 96,
      tempos: [
        { tick: 0, bpm: 90 },
        { tick: 384, bpm: 150 },
      ],
      timeSignatures: [{ tick: 0, numerator: 3, denominator: 4 }],
      tracks: [
        {
          name: "Gtr",
          program: 27,
          channel: 2,
          notes: [
            { midi: 60, startTick: 0, endTick: 96, velocity: 1 },
            { midi: 64, startTick: 96, endTick: 400, velocity: 0.5 },
          ],
        },
      ],
    });
    const m = parseMidi(bytes);
    expect(m.ppq).toBe(96);
    expect(m.tempos.map((t) => Math.round(t.bpm))).toEqual([90, 150]);
    expect(m.timeSignatures).toEqual([{ tick: 0, numerator: 3, denominator: 4 }]);
    const t = m.tracks[1]!;
    expect(t.name).toBe("Gtr");
    expect(t.programs).toEqual({ 2: 27 });
    expect(t.notes.map((n) => [n.channel, n.midi, n.startTick, n.endTick])).toEqual([
      [2, 60, 0, 96],
      [2, 64, 96, 400],
    ]);
    expect(t.notes[1]!.velocity).toBeCloseTo(64 / 127, 2);
  });

  it("rejects non-MIDI data and SMPTE timing", () => {
    expect(() => parseMidi(new TextEncoder().encode("hello world, not midi"))).toThrow(MidiParseError);
    const smpte = writeMidi({ ppq: 96, tracks: [] });
    smpte[12] = 0xe7;
    expect(() => parseMidi(smpte)).toThrow(/SMPTE/);
  });
});

describe("MIDI → Song (fingering optimizer)", () => {
  const { song, warnings } = midiToSong(fixture, "fixture-melody.mid");

  it("creates guitar and bass tracks and skips drums", () => {
    expect(song.source).toEqual({ format: "midi", fileName: "fixture-melody.mid" });
    expect(song.title).toBe("fixture-melody");
    expect(song.tracks.map((t) => [t.name, t.instrument, t.tuning.length])).toEqual([
      ["Melody", "guitar", 6],
      ["Bass", "bass", 4],
    ]);
    expect(warnings.join(" ")).toMatch(/Drum parts/);
    expect(song.tempoMap).toEqual([
      { tick: 0, bpm: 100 },
      { tick: 3840, bpm: 80 },
    ]);
    expect(song.measures.length).toBeGreaterThanOrEqual(4);
  });

  it("assigns playable string/fret positions that sound the right pitch", () => {
    for (const t of song.tracks) {
      for (const n of t.notes) {
        expect(t.tuning[n.string]! + n.fret).toBe(n.midiNote);
        expect(n.fret).toBeLessThanOrEqual(t.fretCount);
      }
    }
  });

  it("plays the pentatonic run without hand jumps", () => {
    const run = song.tracks[0]!.notes.filter((n) => n.startTick < 4 * 480);
    const fretted = run.filter((n) => n.fret > 0).map((n) => n.fret);
    expect(Math.max(...fretted) - Math.min(...fretted)).toBeLessThanOrEqual(4);
  });

  it("merges a humanized chord into one event on distinct strings", () => {
    const chord = song.tracks[0]!.notes.filter((n) => n.startTick >= 8 * 480 && n.startTick < 12 * 480);
    expect(chord).toHaveLength(5);
    expect(new Set(chord.map((n) => n.startTick)).size).toBe(1);
    expect(new Set(chord.map((n) => n.string)).size).toBe(5);
  });

  it("moves out-of-range notes by octaves and says so", () => {
    const last = song.tracks[0]!.notes[song.tracks[0]!.notes.length - 1]!;
    expect(last.midiNote % 12).toBe(0); // still a C
    expect(last.midiNote).toBeLessThanOrEqual(64 + 24);
    expect(warnings.join(" ")).toMatch(/moved by octaves/);
  });

  it("produces songs the playback engine can compile", () => {
    const tl = compileTimeline(song);
    expect(tl.duration).toBeGreaterThan(5);
    expect(tl.byTrack.get("m0")!.length).toBe(song.tracks[0]!.notes.length);
  });
});
