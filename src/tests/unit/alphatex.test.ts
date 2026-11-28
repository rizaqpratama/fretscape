import { describe, expect, it } from "vitest";
import * as alphaTab from "@coderline/alphatab/core";
import { generateExercise, DEFAULT_EXERCISE } from "@/engine/exercises/technique";
import { STANDARD_TUNING } from "@/engine/fretboard/tuning";
import { createDemoSong } from "@/engine/music/demo-songs";
import { compileFretscript } from "@/engine/music/fretscript";
import type { Song } from "@/engine/music/schema";
import { decompose, songToAlphaTex } from "@/exporters/alphatex";
import { scoreToSong } from "@/parsers/guitar-pro/alphatab-to-song";
import { midiToSong } from "@/parsers/midi/midi-to-song";
import { readFileSync } from "node:fs";

/** Song → alphaTex → alphaTab → our importer. alphaTab throws on invalid alphaTex. */
function roundTrip(song: Song, trackId: string): Song {
  const tex = songToAlphaTex(song, trackId);
  const score = alphaTab.importer.ScoreLoader.loadAlphaTex(tex);
  return scoreToSong(score).song;
}
/** Canonical order (onset, then string): chords may list their notes in any order. */
const sorted = <T extends { startTick: number; string: number }>(notes: readonly T[]) =>
  [...notes].sort((a, b) => a.startTick - b.startTick || a.string - b.string);
const cells = (s: Song) => sorted(s.tracks[0]!.notes).map((n) => `${n.startTick}:${n.string}/${n.fret}`);

describe("rhythm decomposition", () => {
  it("uses single values when possible, dots and triplets where needed", () => {
    expect(decompose(960).map((p) => p.token)).toEqual(["4"]);
    expect(decompose(1440).map((p) => p.token)).toEqual(["4 {d}"]);
    expect(decompose(320).map((p) => p.token)).toEqual(["8 {tu 3}"]);
    expect(decompose(3840 + 960).map((p) => p.token)).toEqual(["1", "4"]);
    expect(decompose(960 + 320).reduce((s, p) => s + p.ticks, 0)).toBe(1280);
    for (const len of [60, 120, 180, 240, 480, 600, 1680, 2400, 3600, 160, 640, 800]) {
      expect(decompose(len).reduce((s, p) => s + p.ticks, 0), String(len)).toBe(len);
    }
  });
});

describe("Song → alphaTex round trip (through alphaTab and our importer)", () => {
  it("keeps every note of the demo lead: strings, frets, onsets, techniques", () => {
    const demo = createDemoSong();
    const back = roundTrip(demo, "lead");
    const lead = demo.tracks.find((t) => t.id === "lead")!;
    expect(cells(back)).toEqual(sorted(lead.notes).map((n) => `${n.startTick}:${n.string}/${n.fret}`));
    const kinds = (notes: Song["tracks"][number]["notes"]) => sorted(notes).map((n) => n.techniques.map((t) => t.type).sort().join("+"));
    expect(kinds(back.tracks[0]!.notes)).toEqual(kinds(lead.notes));
    expect(sorted(back.tracks[0]!.notes).map((n) => n.finger)).toEqual(sorted(lead.notes).map((n) => n.finger));
    expect(back.tempoMap.map((t) => t.bpm)).toEqual([96, 84, 72]);
  });

  it("keeps triplets, dotted notes, bends, harmonics and capo", () => {
    const s = compileFretscript({
      id: "x",
      title: "X",
      tempo: [{ measure: 0, bpm: 100 }],
      tracks: [
        { id: "g", name: "G", tuning: STANDARD_TUNING, capo: 2, measures: [":4. 1/4 :8 1/5 :8t 1/7b2 1/5 1/4 :4 2/12*"] },
      ],
    });
    const back = roundTrip(s, "g");
    expect(cells(back)).toEqual(cells(s));
    expect(back.tracks[0]!.capo).toBe(2);
    expect(back.tracks[0]!.notes[2]!.techniques).toContainEqual({ type: "bend", semitones: 2 });
    expect(back.tracks[0]!.notes[5]!.techniques).toContainEqual({ type: "harmonic", kind: "natural" });
  });

  it("keeps repeats, endings and jumps", () => {
    const s = compileFretscript({
      id: "r",
      title: "R",
      tempo: [{ measure: 0, bpm: 120 }],
      tracks: [{ id: "g", name: "G", tuning: STANDARD_TUNING, measures: [":1 1/0", ":1 1/1", ":1 1/2", ":1 1/3"] }],
    });
    s.measures[0]!.directions = ["segno"];
    s.measures[1]!.repeatStart = true;
    s.measures[2]!.repeatCount = 2;
    s.measures[2]!.alternateEndings = 1;
    s.measures[3]!.alternateEndings = 2;
    s.measures[3]!.directions = ["ds-al-fine"];
    s.measures[0]!.directions = ["segno", "fine"];
    const back = roundTrip(s, "g");
    // Directions are a set (alphaTab may return them in another order).
    expect(back.measures.map((m) => [!!m.repeatStart, m.repeatCount ?? 0, m.alternateEndings ?? 0, [...(m.directions ?? [])].sort()])).toEqual([
      [false, 0, 0, ["fine", "segno"]],
      [true, 0, 0, []],
      [false, 2, 1, []],
      [false, 0, 2, ["ds-al-fine"]],
    ]);
  });

  it("notates generated exercises and MIDI imports without errors, onsets preserved", () => {
    const ex = generateExercise({ ...DEFAULT_EXERCISE, type: "legato", difficulty: 3, notesPerBeat: 3, startBpm: 80, targetBpm: 80 }, {
      tuning: STANDARD_TUNING,
      fretCount: 22,
    });
    const backEx = roundTrip(ex, "exercise");
    expect(cells(backEx)).toEqual(cells(ex));

    const midi = midiToSong(new Uint8Array(readFileSync(new URL("../fixtures/fixture-melody.mid", import.meta.url))), "m.mid").song;
    const backMidi = roundTrip(midi, "m0");
    // MIDI ppq 480 → alphaTab 960: onsets scale by 2 (the humanized chord is snapped together).
    const want = new Set(midi.tracks[0]!.notes.map((n) => Math.round((n.startTick * 2) / 120) * 120));
    for (const n of backMidi.tracks[0]!.notes) expect(want.has(n.startTick)).toBe(true);
  });
});
